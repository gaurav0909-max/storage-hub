"use server"

import { createAdminClient, createSessionClient } from "@/lib/appwrite";
import { InputFile } from "node-appwrite/file";
import { appwriteConfig } from "@/lib/appwrite/config";
import { ID, Models, Query } from "node-appwrite";
import { constructFileUrl, getFileType, parseStringify } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/actions/user.action";
import { MAX_FILE_SIZE } from "@/constants";

const handleError = (error: unknown, message: string) => {
    console.log(error, message);
    throw error;
};

const MAX_SHARED_USERS = 50;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Expected refusals are returned to the browser as { ok: false, message }.
// Thrown errors are hidden by Next.js in production, so the text must be returned.
class ExpectedError extends Error {}
const NOT_OWNER_MESSAGE = "Only the owner can do this.";

const requireUser = async () => {
    const user = await getCurrentUser();
    if (!user || typeof user.$id !== "string" || !user.$id) {
        throw new ExpectedError("Please sign in again.");
    }
    return user;
};

const requireOwnedFile = async (fileId: string) => {
    const user = await requireUser();
    const { databases } = await createAdminClient();

    const fileDoc = await databases
        .getDocument(
            appwriteConfig.databaseId,
            appwriteConfig.filesCollectionId,
            fileId,
            [Query.select(["*", "owner.*"])],
        )
        .catch(() => null);

    const rawOwner = fileDoc?.owner;
    const ownerId: unknown =
        typeof rawOwner === "string" ? rawOwner : rawOwner?.$id;

    // Refuse by default: both IDs must exist and be identical strings.
    // The "users" sharing list is never consulted here.
    const allowed =
        !!fileDoc &&
        typeof ownerId === "string" &&
        ownerId.length > 0 &&
        typeof user.$id === "string" &&
        user.$id.length > 0 &&
        ownerId === user.$id;

    if (!allowed) throw new ExpectedError(NOT_OWNER_MESSAGE);

    return { user, fileDoc, databases };
};

export const uploadFile = async ({ file, path }: UploadFileProps) => {
    const { storage, databases } = await createAdminClient();

    try {
        const user = await requireUser();

        if (!file || file.size <= 0) throw new Error("File is empty");
        if (file.size > MAX_FILE_SIZE) throw new Error("File is too large");

        const inputFile = InputFile.fromBuffer(file, file.name);

        const bucketFile = await storage.createFile(
            appwriteConfig.bucketId,
            ID.unique(),
            inputFile,
        );

        const fileDocument = {
            type: getFileType(bucketFile.name).type,
            name: bucketFile.name,
            url: constructFileUrl(bucketFile.$id),
            extension: getFileType(bucketFile.name).extension,
            size: bucketFile.sizeOriginal,
            owner: user.$id,
            accountId: user.accountId,
            users: [],
            bucketFileId: bucketFile.$id,
        };

        const newFile = await databases
            .createDocument(
                appwriteConfig.databaseId,
                appwriteConfig.filesCollectionId,
                ID.unique(),
                fileDocument,
            )
            .catch(async (error: unknown) => {
                await storage.deleteFile(appwriteConfig.bucketId, bucketFile.$id);
                handleError(error, "Failed to create file document");
            });

        revalidatePath(path);
        return parseStringify(newFile);
    } catch (error) {
        handleError(error, "Failed to upload file");
    }
};

const createQueries = (
    currentUser: Models.Document,
    types: string[],
    searchText: string,
    sort: string,
    limit?: number,
) => {
    const queries = [
        // Appwrite returns only the related row ID unless it is selected
        Query.select(["*", "owner.*"]),
        Query.or([
            Query.equal("owner", [currentUser.$id]),
            Query.contains("users", [currentUser.email]),
        ]),
    ];

    if (types.length > 0) queries.push(Query.equal("type", types));
    if (searchText) queries.push(Query.contains("name", searchText));
    if (limit) queries.push(Query.limit(limit));

    if (sort) {
        const [sortBy, orderBy] = sort.split("-");

        queries.push(
            orderBy === "asc" ? Query.orderAsc(sortBy) : Query.orderDesc(sortBy),
        );
    }

    return queries;
};

export const getFiles = async ({ types = [], searchText = '', sort = '$createdAt-desc', limit }: GetFilesProps) => {
    const { databases } = await createAdminClient();

    try {
        const currentUser = await getCurrentUser()

        if (!currentUser) throw new Error("User not found")

        const queries = createQueries(currentUser, types, searchText, sort, limit)


        const files = await databases.listDocuments(
            appwriteConfig.databaseId,
            appwriteConfig.filesCollectionId,
            queries
        );

        return parseStringify(files);
    } catch (error) {
        handleError(error, "Failed to get files")
    }
}

export const renameFile = async ({
    fileId,
    name,
    path,
}: RenameFileProps): Promise<FileActionResult> => {
    try {
        const { fileDoc, databases } = await requireOwnedFile(fileId);

        // The extension always comes from the stored document, never the browser
        const extension: string = fileDoc.extension ?? "";
        let base = String(name ?? "").trim();
        if (extension && base.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) {
            base = base.slice(0, -(extension.length + 1)).trim();
        }
        if (!base) throw new ExpectedError("Name cannot be empty.");

        const updatedFile = await databases.updateDocument(
            appwriteConfig.databaseId,
            appwriteConfig.filesCollectionId,
            fileId,
            { name: extension ? `${base}.${extension}` : base },
        );

        revalidatePath(path);

        return { ok: true, file: parseStringify(updatedFile) };
    } catch (error) {
        if (error instanceof ExpectedError) return { ok: false, message: error.message };
        handleError(error, "Failed to rename file");
        return { ok: false, message: "Something went wrong. Please try again." };
    }
};

export const updateFileUsers = async ({
    fileId,
    emails,
    path,
}: UpdateFileUsersProps): Promise<FileActionResult> => {
    try {
        const { databases } = await requireOwnedFile(fileId);

        const cleaned = [
            ...new Set((emails ?? []).map((e) => String(e).trim().toLowerCase())),
        ];
        if (cleaned.some((e) => !EMAIL_REGEX.test(e))) {
            throw new ExpectedError("Enter valid email addresses.");
        }
        if (cleaned.length > MAX_SHARED_USERS) {
            throw new ExpectedError(`You can share with at most ${MAX_SHARED_USERS} people.`);
        }

        const updatedFile = await databases.updateDocument(
            appwriteConfig.databaseId,
            appwriteConfig.filesCollectionId,
            fileId,
            { users: cleaned },
        );

        revalidatePath(path);

        return { ok: true, file: parseStringify(updatedFile) };
    } catch (error) {
        if (error instanceof ExpectedError) return { ok: false, message: error.message };
        handleError(error, "Failed to share file");
        return { ok: false, message: "Something went wrong. Please try again." };
    }
};

export const deleteFile = async ({
    fileId,
    path,
}: DeleteFileProps): Promise<FileActionResult> => {
    try {
        const { fileDoc, databases } = await requireOwnedFile(fileId);
        const { storage } = await createAdminClient();

        await databases.deleteDocument(
            appwriteConfig.databaseId,
            appwriteConfig.filesCollectionId,
            fileId,
        );

        await storage.deleteFile(appwriteConfig.bucketId, fileDoc.bucketFileId);

        revalidatePath(path);

        return { ok: true };
    } catch (error) {
        if (error instanceof ExpectedError) return { ok: false, message: error.message };
        handleError(error, "Failed to delete file");
        return { ok: false, message: "Something went wrong. Please try again." };
    }
};

export async function getTotalSpaceUsed() {
    try {
        const { databases } = await createSessionClient();
        const currentUser = await getCurrentUser();
        if (!currentUser) throw new Error("User is not authenticated.");

        // Appwrite returns at most 25 rows by default, so read every page
        const documents: Models.Document[] = [];
        const PAGE_SIZE = 100;
        let cursor: string | undefined;
        while (true) {
            const page = await databases.listDocuments(
                appwriteConfig.databaseId,
                appwriteConfig.filesCollectionId,
                [
                    Query.equal("owner", [currentUser.$id]),
                    Query.limit(PAGE_SIZE),
                    ...(cursor ? [Query.cursorAfter(cursor)] : []),
                ],
            );
            documents.push(...page.documents);
            if (page.documents.length < PAGE_SIZE) break;
            cursor = page.documents[page.documents.length - 1].$id;
        }

        const totalSpace = {
            image: { size: 0, latestDate: "" },
            document: { size: 0, latestDate: "" },
            video: { size: 0, latestDate: "" },
            audio: { size: 0, latestDate: "" },
            other: { size: 0, latestDate: "" },
            used: 0,
            all: 2 * 1024 * 1024 * 1024 /* 2GB available bucket storage */,
        };

        documents.forEach((file) => {
            const fileType = file.type as FileType;
            totalSpace[fileType].size += file.size;
            totalSpace.used += file.size;

            if (
                !totalSpace[fileType].latestDate ||
                new Date(file.$updatedAt) > new Date(totalSpace[fileType].latestDate)
            ) {
                totalSpace[fileType].latestDate = file.$updatedAt;
            }
        });

        return parseStringify(totalSpace);
    } catch (error) {
        handleError(error, "Error calculating total space used:, ");
    }
}
