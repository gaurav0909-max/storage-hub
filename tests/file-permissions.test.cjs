// Run with: node --test tests/file-permissions.test.cjs
// Loads lib/actions/file.action.ts with a mocked Appwrite client and checks that
// only the file's owner can rename, share or delete. No extra packages needed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const USER_A = { $id: "user_A_1111", email: "a@example.test", accountId: "acc_A" };
const USER_B = { $id: "user_B_2222", email: "b@example.test", accountId: "acc_B" };

function load(state) {
  const file = path.join(__dirname, "..", "lib", "actions", "file.action.ts");
  const src = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });

  const writes = [];
  const databases = {
    getDocument: async () => {
      if (!state.doc) throw new Error("not found");
      return structuredClone(state.doc);
    },
    updateDocument: async (...a) => {
      if (state.failWrites) throw new Error("backend down");
      return (writes.push("updateDocument"), { ...state.doc, ...a[3] });
    },
    deleteDocument: async () => (writes.push("deleteDocument"), {}),
    listDocuments: async () => ({ documents: [], total: 0 }),
    createDocument: async () => (writes.push("createDocument"), {}),
  };
  const storage = {
    deleteFile: async () => (writes.push("storage.deleteFile"), {}),
    createFile: async () => (writes.push("storage.createFile"), { $id: "b1", name: "x.pdf", sizeOriginal: 1 }),
  };

  const mocks = {
    "@/lib/appwrite": {
      createAdminClient: async () => ({ databases, storage }),
      createSessionClient: async () => ({ databases }),
    },
    "@/lib/appwrite/config": {
      appwriteConfig: { databaseId: "db", filesCollectionId: "files", usersCollectionId: "users", bucketId: "bucket" },
    },
    "@/lib/actions/user.action": { getCurrentUser: async () => state.user },
    "@/lib/utils": {
      constructFileUrl: () => "url",
      getFileType: () => ({ type: "document", extension: "pdf" }),
      parseStringify: (v) => JSON.parse(JSON.stringify(v)),
    },
    "@/constants": { MAX_FILE_SIZE: 50 * 1000 * 1000 },
    "next/cache": { revalidatePath: () => {} },
    "node-appwrite/file": { InputFile: { fromBuffer: () => ({}) } },
  };
  const realRequire = require;
  const mod = { exports: {} };
  const origLog = console.log;
  console.log = () => {}; // silence handleError and the temporary ownership log
  new Function("require", "module", "exports", outputText)(
    (id) => (id in mocks ? mocks[id] : realRequire(id)),
    mod,
    mod.exports,
  );
  return { actions: mod.exports, writes, restore: () => (console.log = origLog) };
}

const baseDoc = (owner) => ({
  $id: "file1", name: "report.pdf", extension: "pdf", bucketFileId: "bf1",
  owner, users: [USER_B.email],
});

const calls = {
  rename: (a) => a.renameFile({ fileId: "file1", name: "new", path: "/" }),
  share: (a) => a.updateFileUsers({ fileId: "file1", emails: ["c@example.test"], path: "/" }),
  delete: (a) => a.deleteFile({ fileId: "file1", path: "/" }),
};

const scenarios = [
  { label: "signed out", user: null, owner: { $id: USER_A.$id }, ok: false },
  { label: "shared-with user B", user: USER_B, owner: { $id: USER_A.$id }, ok: false },
  { label: "owner A (owner as object)", user: USER_A, owner: { $id: USER_A.$id }, ok: true },
  { label: "owner A (owner as string id)", user: USER_A, owner: USER_A.$id, ok: true },
  { label: "owner missing on document", user: USER_A, owner: undefined, ok: false },
  { label: "user without $id", user: { email: USER_A.email }, owner: { $id: USER_A.$id }, ok: false },
  { label: "both IDs missing", user: { email: "x@example.test" }, owner: {}, ok: false },
];

for (const sc of scenarios) {
  for (const [name, run] of Object.entries(calls)) {
    test(`${name} — ${sc.label} -> ${sc.ok ? "succeeds" : "refused (ok:false), no write"}`, async () => {
      const { actions, writes, restore } = load({ user: sc.user, doc: baseDoc(sc.owner) });
      try {
        const result = await run(actions);
        if (sc.ok) {
          assert.equal(result.ok, true);
          assert.ok(writes.length > 0, "owner should write");
        } else {
          assert.equal(result.ok, false, "refused action must return ok: false");
          assert.equal(typeof result.message, "string");
          assert.ok(result.message.length > 0);
          assert.deepEqual(writes, [], "no write call may happen");
        }
      } finally {
        restore();
      }
    });
  }
}

test("non-owner gets the exact owner-only message", async () => {
  const { actions, writes, restore } = load({ user: USER_B, doc: baseDoc({ $id: USER_A.$id }) });
  try {
    for (const run of Object.values(calls)) {
      assert.deepEqual(await run(actions), { ok: false, message: "Only the owner can do this." });
    }
    assert.deepEqual(writes, []);
  } finally { restore(); }
});

test("invalid share emails return ok:false and do not write", async () => {
  const { actions, writes, restore } = load({ user: USER_A, doc: baseDoc({ $id: USER_A.$id }) });
  try {
    const r = await actions.updateFileUsers({ fileId: "file1", emails: ["not-an-email"], path: "/" });
    assert.equal(r.ok, false);
    assert.deepEqual(writes, []);
  } finally { restore(); }
});

test("unexpected backend errors still throw (the UI shows the generic message)", async () => {
  const { actions, restore } = load({ user: USER_A, doc: baseDoc({ $id: USER_A.$id }), failWrites: true });
  try {
    await assert.rejects(calls.rename(actions), /backend down/);
  } finally { restore(); }
});

test("upload — signed out is refused and nothing is stored", async () => {
  const { actions, writes, restore } = load({ user: null, doc: null });
  try {
    await assert.rejects(actions.uploadFile({ file: { size: 10, name: "a.pdf" }, path: "/" }));
    assert.deepEqual(writes, []);
  } finally { restore(); }
});

test("upload — empty and over-50MB files are refused on the server", async () => {
  const { actions, writes, restore } = load({ user: USER_A, doc: null });
  try {
    await assert.rejects(actions.uploadFile({ file: { size: 0, name: "a.pdf" }, path: "/" }));
    await assert.rejects(actions.uploadFile({ file: { size: 50 * 1000 * 1000 + 1, name: "a.pdf" }, path: "/" }));
    assert.deepEqual(writes, []);
  } finally { restore(); }
});
