"use client";
import React, { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Image from "next/image";
import { Models } from "node-appwrite";
import { actionsDropdownItems } from "@/constants";
import { constructDownloadUrl } from "@/lib/utils";
import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import {
  deleteFile,
  renameFile,
  updateFileUsers,
} from "@/lib/actions/file.action";
import { usePathname } from "next/navigation";
import { FileDetails, ShareInput } from "./ActionsModalContent";

const OWNER_ONLY_ACTIONS = ["rename", "share", "delete"];
const UNEXPECTED_ERROR_MESSAGE = "Something went wrong. Please try again.";

const ActionDropdown = ({
  file,
  currentUserId,
}: {
  file: Models.Document;
  currentUserId?: string;
}) => {
  // Hiding buttons is only for clarity; the server enforces ownership.
  const ownerId = typeof file.owner === "string" ? file.owner : file.owner?.$id;
  const isOwner = !!currentUserId && !!ownerId && ownerId === currentUserId;
  const visibleActions = actionsDropdownItems.filter(
    (item) => isOwner || !OWNER_ONLY_ACTIONS.includes(item.value),
  );

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [action, setAction] = useState<ActionType | null>(null);
  const [name, setName] = useState(file.name);
  const [isLoading, setIsLoading] = useState(false);
  const [emails, setEmails] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState("");

  const path = usePathname();

  const closeAllModels = () => {
    setIsModalOpen(false);
    setIsDropdownOpen(false);
    setAction(null);
    setName(file.name);
    setErrorMessage("");
  };

  const handleRemoveUser = async (email: string) => {
    const updatedEmails = file.users.filter((e: string) => e !== email);

    setErrorMessage("");
    try {
      const result = await updateFileUsers({
        fileId: file.$id,
        emails: updatedEmails,
        path,
      });

      if (result?.ok) {
        setEmails([]);
        closeAllModels();
      } else {
        setErrorMessage(result?.message || UNEXPECTED_ERROR_MESSAGE);
      }
    } catch {
      setErrorMessage(UNEXPECTED_ERROR_MESSAGE);
    }
  };

  const handleActions = async () => {
    if (!action) return;
    setIsLoading(true);
    setErrorMessage("");
    const actions = {
      rename: () =>
        renameFile({
          fileId: file.$id,
          name,
          path,
        }),

      share: () =>
        updateFileUsers({
          fileId: file.$id,
          // Add to the people who already have access instead of replacing them
          emails: [...new Set([...file.users, ...emails.filter(Boolean)])],
          path,
        }),
      delete: () =>
        deleteFile({ fileId: file.$id, path }),
    };
    try {
      const result = await actions[action.value as keyof typeof actions]();

      if (result?.ok) {
        setEmails([]);
        closeAllModels();
      } else {
        // Keep the window open and explain why
        setErrorMessage(result?.message || UNEXPECTED_ERROR_MESSAGE);
      }
    } catch {
      setErrorMessage(UNEXPECTED_ERROR_MESSAGE);
    } finally {
      setIsLoading(false);
    }
  };

  const renderDialogContent = () => {
    if (!action) return null;

    const { value, label } = action;
    return (
      <DialogContent className="shad-dialog button">
        <DialogHeader className="flex flex-col gap-3">
          <DialogTitle className="text-center text-light-100">
            {label}
          </DialogTitle>
          {value === "rename" && (
            <Input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          {value === "details" && <FileDetails file={file} />}
          {value === "share" && (
            <ShareInput
              file={file}
              onInputChange={setEmails}
              onRemove={handleRemoveUser}
            />
          )}
          {value === "delete" && (
            <p className="delete-confirmation">
              Are you sure you want to delete
              <span className="delete-file-name"> {file.name}</span>?
            </p>
          )}
          {errorMessage && (
            <p role="alert" className="text-center text-sm font-medium text-red-500">
              {errorMessage}
            </p>
          )}
        </DialogHeader>
        {["rename", "delete", "share"].includes(value) && (
          <DialogFooter className="flex flex-col gap-3 md:flex-row ">
            <Button onClick={closeAllModels} className="modal-cancel-button">
              Cancel
            </Button>
            <Button onClick={handleActions} className="modal-submit-button">
              <p className="capitalize">{value}</p>
              {isLoading && (
                <Image
                  src="/assets/icons/loader.svg"
                  alt="loader"
                  width={24}
                  height={24}
                  className="animate-spin"
                />
              )}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    );
  };

  return (
    <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
      <DropdownMenu open={isDropdownOpen} onOpenChange={setIsDropdownOpen}>
        <DropdownMenuTrigger className="shad-no-focus">
          <Image
            src="/assets/icons/dots.svg"
            alt="dots"
            width={34}
            height={34}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel className="max-w-[200px] truncate">
            {file.name}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {visibleActions.map((actionItem) => (
            <DropdownMenuItem
              key={actionItem.value}
              className="shad-dropdown-item"
              onClick={() => {
                setAction(actionItem);
                if (
                  ["rename", "delete", "share", "details"].includes(
                    actionItem.value
                  )
                ) {
                  setIsModalOpen(true);
                }
              }}
            >
              {actionItem.value === "download" ? (
                <Link
                  href={constructDownloadUrl(file.bucketFileId)}
                  download={file.name}
                  className="flex items-center gap-2"
                >
                  <Image
                    src={actionItem.icon}
                    alt={actionItem.label}
                    width={30}
                    height={30}
                  />
                  {actionItem.label}
                </Link>
              ) : (
                <div className="flex items-center gap-2">
                  <Image
                    src={actionItem.icon}
                    alt={actionItem.label}
                    width={30}
                    height={30}
                  />
                  {actionItem.label}
                </div>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {action && renderDialogContent()}
    </Dialog>
  );
};

export default ActionDropdown;
