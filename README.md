# Storage Hub

Secure cloud file management with uploads, previews and share links.

**Live demo:** https://storage-hub.vercel.app

## Tech stack

- Next.js 15 (App Router, Server Actions)
- TypeScript
- Tailwind CSS with shadcn/ui
- Appwrite (auth, database, file storage)

## Features

- Sign up and sign in with a one-time code sent by email
- Drag-and-drop uploads, up to 50 MB per file
- Image thumbnails and file-type icons
- Rename, download, delete and view file details
- Share files with other users by email
- Search by name and sort by date, name or size
- Separate views for documents, images, media and other files
- Dashboard with storage used per file type

## Local setup

You need Node.js 20 or later and an [Appwrite](https://appwrite.io) project.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in the values:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_APPWRITE_ENDPOINT` | API endpoint, for example `https://<region>.cloud.appwrite.io/v1` |
   | `NEXT_PUBLIC_APPWRITE_PROJECT` | Project ID |
   | `NEXT_PUBLIC_APPWRITE_DATABASE` | Database ID |
   | `NEXT_PUBLIC_APPWRITE_USERS_COLLECTION` | ID of the `users` collection |
   | `NEXT_PUBLIC_APPWRITE_FILES_COLLECTION` | ID of the `files` collection |
   | `NEXT_PUBLIC_APPWRITE_BUCKET` | Storage bucket ID |
   | `NEXT_APPWRITE_KEY` | Server API key (secret, never commit it) |

3. Set up Appwrite:

   - **Auth:** enable Email OTP.
   - **`users` collection:** `fullName` (string 255), `email` (email), `avatar` (URL), `accountId` (string 255), all required. Index `email` and `accountId`.
   - **`files` collection:** `name` (string 255), `url` (URL), `type` (enum: `image`, `document`, `video`, `audio`, `other`), `bucketFileId` (string 255), `accountId` (string 255), all required; `extension` (string 50), `size` (integer), `users` (string array) and `owner` (many-to-one relationship to `users`). Full-text index on `name`, index on `type`.
   - **Collection permissions:** `read` for the `users` role. All writes go through the server with the API key.
   - **Storage bucket:** maximum file size 50 MB, `read` for `any` so that file links open.
   - **API key scopes:** read and write for users, sessions, databases, collections, documents, files and buckets.
   - **Web platforms:** `localhost` and your deployment domain.

4. Start the app and open http://localhost:3000:

   ```bash
   npm run dev
   ```
