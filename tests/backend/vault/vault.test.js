const { after, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const dotenv = require("dotenv");

dotenv.config({
  path: path.resolve(__dirname, "../../../backend/.env.test"),
  override: true,
});

assert.equal(
  process.env.DB_NAME,
  "cadence_test",
  "Backend tests must target the isolated cadence_test database"
);

const request = require("supertest");
const app = require("../../../backend/src/app");
const pool = require("../../../backend/src/config/db");

const PASSWORD = "Cadence-vault-password-2026!";
const BASE = "/api/vault";
const VAULT_DIR = path.resolve(__dirname, "../../../backend/uploads/vault-docs");
const MARK = "cadence-vaulttest";
const MAX_INT = 2147483647;
const TXT = "text/plain";
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const OCTET = "application/octet-stream";
const URL_ERROR = "urlPath must be an HTTP or HTTPS URL";
const ONE_OF = "Choose exactly one subject or folder";
const DUP_RESOURCE = "A resource with this title already exists in this location";
const DUP_FILE = "A file with this title already exists in this location";

const pdfBuf = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Pages /Kids [] /Count 3 >>\nendobj\n%%EOF\n");

function makeZip(names) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const name of names) {
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(nameBuf.length, 26);
    const localFull = Buffer.concat([local, nameBuf]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    locals.push(localFull);
    offset += localFull.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

async function signUp(createdUserIds, label) {
  const email = `cadence-vault-${label}-${randomUUID()}@example.test`;
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email, password: PASSWORD });
  if (res.body && res.body.user && res.body.user.id) {
    createdUserIds.push(res.body.user.id);
  }
  assert.equal(res.status, 201);
  return { id: res.body.user.id, token: res.body.token };
}

function api(token, method, url, body) {
  const req = request(app)[method](url).set("Authorization", `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
}

function upload(token, buf, filename, mime, fields = {}) {
  let req = request(app).post(`${BASE}/upload`);
  if (token) req = req.set("Authorization", `Bearer ${token}`);
  for (const [key, value] of Object.entries(fields)) req = req.field(key, value);
  return req.attach("file", buf, { filename, contentType: mime });
}

async function addSubject(token, name) {
  const res = await api(token, "post", "/api/subjects", { name, color: "#14b8a6" });
  assert.equal(res.status, 201, `create subject ${name}`);
  return res.body.subject;
}

async function addLink(token, extra, title = "Link") {
  const res = await api(token, "post", `${BASE}/items`, {
    resourceType: "link",
    title,
    urlPath: "https://example.com",
    ...extra,
  });
  assert.equal(res.status, 201, `create link ${title}`);
  return res.body;
}

async function addFile(token, filename, fields = {}, buf = Buffer.from("hello\n")) {
  const res = await upload(token, buf, filename, TXT, fields);
  assert.equal(res.status, 201, `upload ${filename}`);
  return res.body;
}

async function listVault(token) {
  const res = await api(token, "get", BASE);
  assert.equal(res.status, 200);
  return res.body;
}

async function getItem(token, id) {
  const body = await listVault(token);
  return body.items.find((i) => i.id === id);
}

const onDisk = (resource) =>
  fs.existsSync(path.join(VAULT_DIR, path.basename(resource.url_path)));

// Only files created by these test users and carrying the test marker are ever touched.
function userFiles(userIds) {
  return fs
    .readdirSync(VAULT_DIR)
    .filter((f) => f.includes(MARK) && userIds.some((id) => f.startsWith(`user-${id}-`)));
}

function removeUserFiles(userIds) {
  for (const f of userFiles(userIds)) fs.unlinkSync(path.join(VAULT_DIR, f));
}

async function cleanupUsers(ids) {
  if (ids.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::int[])", [ids]);
  }
}

test("vault routes reject missing tokens", async () => {
  const calls = [
    ["get", BASE],
    ["post", `${BASE}/items`],
    ["patch", `${BASE}/items/1`],
    ["delete", `${BASE}/items/1`],
    ["delete", `${BASE}/folders/x`],
    ["delete", `${BASE}/subjects/1`],
    ["post", `${BASE}/upload`],
  ];
  for (const [method, url] of calls) {
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `${method} ${url}`);
  }
});

test("json create trims values, supports subjects and persists", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "create");
    const subject = await addSubject(user.token, "VaultSubj");

    const inFolder = await addLink(
      user.token,
      { folderName: "  Notes  ", urlPath: " https://example.com/x " },
      "  Site  "
    );
    assert.equal(inFolder.user_id, user.id);
    assert.equal(inFolder.folder_name, "Notes");
    assert.equal(inFolder.title, "Site");
    assert.equal(inFolder.url_path, "https://example.com/x");
    assert.equal(inFolder.subject_id, null);
    assert.equal(inFolder.resource_type, "link");
    assert.equal(inFolder.file_size_bytes, null);
    assert.equal(inFolder.mime_type, null);
    assert.equal(inFolder.page_count, null);

    const placeholder = await addLink(
      user.token,
      { subjectId: subject.id, urlPath: "#" },
      "Placeholder"
    );
    assert.equal(placeholder.url_path, "#");
    assert.equal(placeholder.subject_id, subject.id);
    assert.equal(placeholder.folder_name, null);

    const stringId = await addLink(user.token, { subjectId: String(subject.id) }, "String id");
    assert.equal(stringId.subject_id, subject.id);

    const pdfLink = await addLink(
      user.token,
      { folderName: "F1", resourceType: "pdf" },
      "Json pdf"
    );
    assert.equal(pdfLink.resource_type, "pdf");

    const body = await listVault(user.token);
    assert.equal(body.items.length, 4);
    const stored = body.items.find((i) => i.id === placeholder.id);
    assert.equal(stored.subject_name, "VaultSubj");
    assert.equal(stored.url_path, "#");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("json create validates input and stores nothing when it fails", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "createbad");
    const b = await signUp(createdUserIds, "createbadb");
    const subA = await addSubject(a.token, "Mine");
    const subB = await addSubject(b.token, "Theirs");
    const base = { folderName: "F1", resourceType: "link", title: "T", urlPath: "https://example.com" };
    const noFolder = { resourceType: "link", title: "T", urlPath: "https://example.com" };
    const cases = [
      ["both subject and folder", { ...base, subjectId: subA.id }, ONE_OF],
      ["neither subject nor folder", noFolder, ONE_OF],
      ["type docx", { ...base, resourceType: "docx" }, "resourceType must be 'pdf' or 'link'"],
      ["pdf with placeholder url", { ...base, resourceType: "pdf", urlPath: "#" }, URL_ERROR],
      ["blank title", { ...base, title: "  " }, "title is required"],
      ["numeric title", { ...base, title: 5 }, "title is required"],
      ["title 256", { ...base, title: "x".repeat(256) }, "title must be 255 characters or fewer"],
      ["javascript url", { ...base, urlPath: "javascript:alert(1)" }, URL_ERROR],
      ["ftp url", { ...base, urlPath: "ftp://example.com/a" }, URL_ERROR],
      ["missing url", { folderName: "F1", resourceType: "link", title: "T" }, URL_ERROR],
      ["oversized subjectId", { ...noFolder, subjectId: MAX_INT + 1 }, "subjectId must be a positive integer"],
      ["fractional subjectId", { ...noFolder, subjectId: 1.5 }, "subjectId must be a positive integer"],
      ["foreign subjectId", { ...noFolder, subjectId: subB.id }, "Invalid subjectId"],
      ["nonexistent subjectId", { ...noFolder, subjectId: MAX_INT }, "Invalid subjectId"],
      ["folder 121", { ...base, folderName: "f".repeat(121) }, "folderName must be 120 characters or fewer"],
      ["blank folder", { ...base, folderName: "   " }, "folderName must be a non-empty string"],
      ["numeric folder", { ...base, folderName: 5 }, "folderName must be a non-empty string"],
      ["array body", [base], "Invalid request body"],
    ];
    for (const [label, body, error] of cases) {
      const res = await api(a.token, "post", `${BASE}/items`, body);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error, error, label);
    }
    assert.deepEqual((await listVault(a.token)).items, []);
    assert.deepEqual((await listVault(b.token)).items, []);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("json create accepts boundary lengths and enforces unique titles per location", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "bounds");
    const subject = await addSubject(user.token, "Unique");

    const longTitle = await addLink(user.token, { folderName: "F" }, "y".repeat(255));
    assert.equal(longTitle.title.length, 255);
    const longFolder = await addLink(user.token, { folderName: "f".repeat(120) }, "F120");
    assert.equal(longFolder.folder_name.length, 120);

    await addLink(user.token, { folderName: "Notes" }, "Site");
    const dup = await api(user.token, "post", `${BASE}/items`, {
      folderName: "Notes",
      resourceType: "link",
      title: " SITE ",
      urlPath: "https://example.com",
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, DUP_RESOURCE);

    await addLink(user.token, { folderName: "Other" }, "Site");
    await addLink(user.token, { subjectId: subject.id }, "Site");
    const dupSubject = await api(user.token, "post", `${BASE}/items`, {
      subjectId: subject.id,
      resourceType: "link",
      title: "site",
      urlPath: "https://example.com",
    });
    assert.equal(dupSubject.status, 409);
    assert.equal(dupSubject.body.error, DUP_RESOURCE);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("list groups by subject and folder and isolates users", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "lista");
    const b = await signUp(createdUserIds, "listb");
    assert.deepEqual(await listVault(a.token), { items: [], bySubject: [], byFolder: [] });

    const subject = await addSubject(a.token, "Physics");
    await addLink(a.token, { subjectId: subject.id }, "s-one");
    await addLink(a.token, { subjectId: subject.id }, "s-two");
    await addLink(a.token, { folderName: "Alpha" }, "f-one");
    await addLink(b.token, { folderName: "Alpha" }, "other");

    const body = await listVault(a.token);
    assert.equal(body.items.length, 3);
    assert.equal(body.bySubject.length, 1);
    assert.equal(body.bySubject[0].subjectId, subject.id);
    assert.equal(body.bySubject[0].subjectName, "Physics");
    assert.equal(body.bySubject[0].items.length, 2);
    assert.equal(body.byFolder.length, 1);
    assert.equal(body.byFolder[0].folderName, "Alpha");
    assert.equal(body.byFolder[0].items.length, 1);
    assert.equal(body.items.find((i) => i.title === "s-one").subject_name, "Physics");

    const other = await listVault(b.token);
    assert.deepEqual(other.items.map((i) => i.title), ["other"]);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("update renames and moves resources and keeps titles unique", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "update");
    const subject = await addSubject(user.token, "Move target");
    const item = await addLink(user.token, { folderName: "U1" }, "Upd");
    await addLink(user.token, { folderName: "U1" }, "Upd2");
    const P = `${BASE}/items/${item.id}`;

    const renamed = await api(user.token, "patch", P, { title: "  Renamed  " });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.id, item.id);
    assert.equal(renamed.body.title, "Renamed");
    assert.equal(renamed.body.folder_name, "U1");
    assert.equal(renamed.body.created_at, item.created_at);
    assert.equal((await getItem(user.token, item.id)).title, "Renamed");

    const sibling = await api(user.token, "patch", P, { title: "UPD2" });
    assert.equal(sibling.status, 409);
    assert.equal(sibling.body.error, DUP_RESOURCE);

    const toSubject = await api(user.token, "patch", P, { subjectId: subject.id });
    assert.equal(toSubject.status, 200);
    assert.equal(toSubject.body.subject_id, subject.id);
    assert.equal(toSubject.body.folder_name, null);

    const toFolder = await api(user.token, "patch", P, { folderName: "U2" });
    assert.equal(toFolder.status, 200);
    assert.equal(toFolder.body.subject_id, null);
    assert.equal(toFolder.body.folder_name, "U2");

    const stored = await getItem(user.token, item.id);
    assert.equal(stored.folder_name, "U2");
    assert.equal(stored.subject_id, null);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("update rejects invalid input and foreign users and leaves the row unchanged", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "updbad");
    const b = await signUp(createdUserIds, "updbadb");
    const subA = await addSubject(a.token, "Mine");
    const subB = await addSubject(b.token, "Theirs");
    const item = await addLink(a.token, { folderName: "Keep" }, "Safe");
    const before = await getItem(a.token, item.id);
    const P = `${BASE}/items/${item.id}`;

    const cases = [
      ["blank title", { title: " " }, "title cannot be empty"],
      ["title 256", { title: "x".repeat(256) }, "title must be 255 characters or fewer"],
      ["resourceType change", { resourceType: "pdf" }, "resourceType cannot be changed after creation"],
      ["empty body", {}, "No valid fields provided to update"],
      ["same resourceType only", { resourceType: "link" }, "No valid fields provided to update"],
      [
        "both subject and folder",
        { subjectId: subA.id, folderName: "X" },
        "Provide only one of subjectId or folderName when moving a resource",
      ],
      ["subjectId null", { subjectId: null }, "Resource must belong to exactly one subject or folder"],
      ["folderName null", { folderName: null }, "Resource must belong to exactly one subject or folder"],
      ["foreign subject", { subjectId: subB.id }, "Invalid subjectId"],
      ["oversized subject", { subjectId: MAX_INT + 1 }, "subjectId must be a positive integer or null"],
      ["garbage subject", { subjectId: "abc" }, "subjectId must be a positive integer or null"],
      ["folder 121", { folderName: "f".repeat(121) }, "folderName must be 120 characters or fewer"],
      ["array body", [{ title: "x" }], "Invalid request body"],
    ];
    for (const [label, body, error] of cases) {
      const res = await api(a.token, "patch", P, body);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error, error, label);
    }

    // the item is checked for ownership before the body, so a foreign user always gets 404
    for (const body of [{ title: "Hijack" }, {}]) {
      const res = await api(b.token, "patch", P, body);
      assert.equal(res.status, 404);
      assert.equal(res.body.error, "Resource not found");
    }
    const foreignDelete = await api(b.token, "delete", P);
    assert.equal(foreignDelete.status, 404);

    assert.deepEqual(await getItem(a.token, item.id), before);
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("malformed and oversized ids return 400 and missing ids return 404", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "ids");
    for (const id of [String(MAX_INT + 1), "0", "abc", "1.5", "01"]) {
      const patch = await api(user.token, "patch", `${BASE}/items/${id}`, { title: "x" });
      assert.equal(patch.status, 400, `PATCH ${id}`);
      assert.equal(patch.body.error, "Invalid id");
      const del = await api(user.token, "delete", `${BASE}/items/${id}`);
      assert.equal(del.status, 400, `DELETE ${id}`);
      assert.equal(del.body.error, "Invalid id");
    }
    for (const id of [String(MAX_INT + 1), "abc"]) {
      const res = await api(user.token, "delete", `${BASE}/subjects/${id}`);
      assert.equal(res.status, 400, `subject ${id}`);
      assert.equal(res.body.error, "Invalid subject id");
    }
    const patch = await api(user.token, "patch", `${BASE}/items/${MAX_INT}`, { title: "x" });
    assert.equal(patch.status, 404);
    const del = await api(user.token, "delete", `${BASE}/items/${MAX_INT}`);
    assert.equal(del.status, 404);
    const subj = await api(user.token, "delete", `${BASE}/subjects/${MAX_INT}`);
    assert.equal(subj.status, 404);
    assert.equal(subj.body.error, "Subject vault is empty or not found");
  } finally {
    await cleanupUsers(createdUserIds);
  }
});

test("upload stores txt, pdf, docx and xlsx files with metadata", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "upload");
    const subject = await addSubject(user.token, "Docs subject");

    const txt = await upload(user.token, Buffer.from("hello\n"), `${MARK}-a.txt`, TXT);
    assert.equal(txt.status, 201);
    assert.equal(txt.body.folder_name, "Custom Workspaces");
    assert.equal(txt.body.subject_id, null);
    assert.equal(txt.body.resource_type, "txt");
    assert.equal(txt.body.title, `${MARK}-a.txt`);
    assert.equal(txt.body.mime_type, TXT);
    assert.equal(Number(txt.body.file_size_bytes), 6);
    assert.equal(txt.body.page_count, null);
    assert.ok(txt.body.url_path.startsWith(`/uploads/vault-docs/user-${user.id}-`));
    assert.ok(onDisk(txt.body), "txt on disk");

    const pdf = await upload(user.token, pdfBuf, `${MARK}-b.pdf`, PDF, { folderName: "Docs" });
    assert.equal(pdf.status, 201);
    assert.equal(pdf.body.resource_type, "pdf");
    assert.equal(pdf.body.folder_name, "Docs");
    assert.equal(pdf.body.page_count, 3);
    assert.equal(Number(pdf.body.file_size_bytes), pdfBuf.length);
    assert.ok(onDisk(pdf.body), "pdf on disk");

    const docx = await upload(
      user.token,
      makeZip(["[Content_Types].xml", "word/document.xml"]),
      `${MARK}-c.docx`,
      DOCX,
      { subjectId: String(subject.id) }
    );
    assert.equal(docx.status, 201);
    assert.equal(docx.body.resource_type, "docx");
    assert.equal(docx.body.subject_id, subject.id);
    assert.equal(docx.body.folder_name, null);

    const xlsx = await upload(
      user.token,
      makeZip(["[Content_Types].xml", "xl/workbook.xml"]),
      `${MARK}-d.xlsx`,
      OCTET,
      { folderName: "Docs" }
    );
    assert.equal(xlsx.status, 201);
    assert.equal(xlsx.body.resource_type, "xlsx");
    assert.equal(xlsx.body.mime_type, OCTET);

    const custom = await upload(user.token, Buffer.from("x\n"), `${MARK}-e.txt`, TXT, {
      title: "  My Title  ",
      folderName: "Docs",
    });
    assert.equal(custom.status, 201);
    assert.equal(custom.body.title, "My Title");

    const body = await listVault(user.token);
    assert.equal(body.items.length, 5);
    assert.equal(userFiles(createdUserIds).length, 5);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("upload rejects bad files and input and leaves nothing on disk", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "uploadbad");
    const b = await signUp(createdUserIds, "uploadbadb");
    const subB = await addSubject(b.token, "Theirs");
    const hello = Buffer.from("x\n");
    const cases = [
      ["unsupported extension", Buffer.from("x"), `${MARK}-x.exe`, OCTET, {}, "Only .pdf, .docx, .xlsx, or .txt files are allowed"],
      ["pdf with text mime", pdfBuf, `${MARK}-m.pdf`, TXT, {}, "File content does not match its extension"],
      ["fake pdf content", Buffer.from("not a pdf"), `${MARK}-f.pdf`, PDF, {}, "File content does not match its type"],
      ["docx not a zip", Buffer.from("not zip"), `${MARK}-z.docx`, DOCX, {}, "File content does not match its type"],
      ["docx without document.xml", makeZip(["[Content_Types].xml"]), `${MARK}-z2.docx`, DOCX, {}, "File content does not match its type"],
      ["txt with NUL byte", Buffer.from("a\u0000b"), `${MARK}-nb.txt`, TXT, {}, "File content does not match its type"],
      ["txt invalid utf8", Buffer.from([0xff, 0xfe, 0x41]), `${MARK}-iu.txt`, TXT, {}, "File content does not match its type"],
      ["empty file", Buffer.alloc(0), `${MARK}-em.txt`, TXT, {}, "Empty files (0 bytes) are not allowed"],
      ["over 5MB", Buffer.alloc(5 * 1024 * 1024 + 1, 97), `${MARK}-big.txt`, TXT, {}, "File exceeds 5MB limit"],
      ["subject and folder", hello, `${MARK}-bs.txt`, TXT, { subjectId: "1", folderName: "X" }, "Choose either subjectId or folderName"],
      ["foreign subjectId", hello, `${MARK}-fs.txt`, TXT, { subjectId: String(subB.id) }, "Invalid subjectId"],
      ["oversized subjectId", hello, `${MARK}-os.txt`, TXT, { subjectId: String(MAX_INT + 1) }, "subjectId must be a positive integer"],
      ["garbage subjectId", hello, `${MARK}-gs.txt`, TXT, { subjectId: "abc" }, "subjectId must be a positive integer"],
      ["title 256", hello, `${MARK}-t6.txt`, TXT, { title: "x".repeat(256) }, "title must be 255 characters or fewer"],
      ["blank title", hello, `${MARK}-bt.txt`, TXT, { title: "   " }, "title must be a non-empty string"],
      ["folder 121", hello, `${MARK}-f1.txt`, TXT, { folderName: "f".repeat(121) }, "folderName must be 120 characters or fewer"],
    ];
    for (const [label, buf, filename, mime, fields, error] of cases) {
      const res = await upload(a.token, buf, filename, mime, fields);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error, error, label);
    }

    const noToken = await upload(null, hello, `${MARK}-n.txt`, TXT);
    assert.equal(noToken.status, 401);
    const noFile = await request(app)
      .post(`${BASE}/upload`)
      .set("Authorization", `Bearer ${a.token}`)
      .field("title", "x");
    assert.equal(noFile.status, 400);
    assert.equal(noFile.body.error, "No file provided");

    assert.deepEqual(userFiles(createdUserIds), []);
    assert.deepEqual((await listVault(a.token)).items, []);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("duplicate upload titles return 409 and leave no extra file", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "uploaddup");
    await addFile(user.token, `${MARK}-dup.txt`, { folderName: "Docs", title: "Report" });
    assert.equal(userFiles(createdUserIds).length, 1);

    const sameTitle = await upload(user.token, Buffer.from("y\n"), `${MARK}-dup2.txt`, TXT, {
      folderName: "Docs",
      title: " report ",
    });
    assert.equal(sameTitle.status, 409);
    assert.equal(sameTitle.body.error, DUP_FILE);

    const sameDefault = await upload(user.token, Buffer.from("y\n"), `${MARK}-dup.txt`, TXT, {
      folderName: "Docs",
    });
    assert.equal(sameDefault.status, 201);
    const again = await upload(user.token, Buffer.from("y\n"), `${MARK}-dup.txt`, TXT, {
      folderName: "Docs",
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.error, DUP_FILE);

    assert.equal(userFiles(createdUserIds).length, 2);
    assert.equal((await listVault(user.token)).items.length, 2);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("deleting an item removes its file and only the owner can delete it", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "delitem");
    const b = await signUp(createdUserIds, "delitemb");
    const file = await addFile(a.token, `${MARK}-d1.txt`, { folderName: "Del" });
    const link = await addLink(a.token, { folderName: "Del" }, "Plain link");
    assert.ok(onDisk(file));

    const foreign = await api(b.token, "delete", `${BASE}/items/${file.id}`);
    assert.equal(foreign.status, 404);
    assert.ok(onDisk(file), "file kept after foreign delete attempt");

    const del = await api(a.token, "delete", `${BASE}/items/${file.id}`);
    assert.equal(del.status, 200);
    assert.deepEqual(del.body, { deleted: true, id: file.id });
    assert.ok(!onDisk(file), "file removed");

    const again = await api(a.token, "delete", `${BASE}/items/${file.id}`);
    assert.equal(again.status, 404);
    assert.equal(again.body.error, "Resource not found");

    const delLink = await api(a.token, "delete", `${BASE}/items/${link.id}`);
    assert.equal(delLink.status, 200);
    assert.deepEqual((await listVault(a.token)).items, []);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a folder removes its rows and files and rejects bad names", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "delfolder");
    const b = await signUp(createdUserIds, "delfolderb");
    const f1 = await addFile(a.token, `${MARK}-g1.txt`, { folderName: "DelF" });
    const f2 = await addFile(a.token, `${MARK}-g2.txt`, { folderName: "DelF" });
    await addLink(a.token, { folderName: "DelF" }, "L");
    await addLink(a.token, { folderName: "Keep" }, "Kept");
    assert.ok(onDisk(f1) && onDisk(f2));

    const foreign = await api(b.token, "delete", `${BASE}/folders/DelF`);
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error, "Folder not found or already empty");
    assert.ok(onDisk(f1) && onDisk(f2), "files kept after foreign delete attempt");

    const del = await api(a.token, "delete", `${BASE}/folders/DelF`);
    assert.equal(del.status, 200);
    assert.deepEqual(del.body, {
      deleted: true,
      folderName: "DelF",
      rowsDeleted: 3,
      filesUnlinked: 2,
    });
    assert.ok(!onDisk(f1) && !onDisk(f2), "files removed");
    const remaining = await listVault(a.token);
    assert.deepEqual(remaining.items.map((i) => i.title), ["Kept"]);

    const again = await api(a.token, "delete", `${BASE}/folders/DelF`);
    assert.equal(again.status, 404);

    for (const name of ["f".repeat(121), "%20%20"]) {
      const res = await api(a.token, "delete", `${BASE}/folders/${name}`);
      assert.equal(res.status, 400, name);
      assert.equal(res.body.error, "Invalid folder name");
    }
    const slash = await api(a.token, "delete", `${BASE}/folders/a%2Fb`);
    assert.equal(slash.status, 404);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a subject vault removes its rows and files but keeps the subject", async () => {
  const createdUserIds = [];
  try {
    const a = await signUp(createdUserIds, "delsubj");
    const b = await signUp(createdUserIds, "delsubjb");
    const subject = await addSubject(a.token, "Vault subject");
    const file = await addFile(a.token, `${MARK}-s1.txt`, { subjectId: String(subject.id) });
    await addLink(a.token, { subjectId: subject.id }, "SL");
    assert.ok(onDisk(file));

    const foreign = await api(b.token, "delete", `${BASE}/subjects/${subject.id}`);
    assert.equal(foreign.status, 404);
    assert.equal(foreign.body.error, "Subject vault is empty or not found");
    assert.ok(onDisk(file), "file kept after foreign delete attempt");

    const del = await api(a.token, "delete", `${BASE}/subjects/${subject.id}`);
    assert.equal(del.status, 200);
    assert.deepEqual(del.body, {
      deleted: true,
      subjectId: subject.id,
      rowsDeleted: 2,
      filesUnlinked: 1,
    });
    assert.ok(!onDisk(file), "file removed");
    assert.deepEqual((await listVault(a.token)).items, []);

    const subjects = await api(a.token, "get", "/api/subjects");
    assert.ok(subjects.body.subjects.some((s) => s.id === subject.id), "subject still exists");

    const again = await api(a.token, "delete", `${BASE}/subjects/${subject.id}`);
    assert.equal(again.status, 404);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

test("deleting a subject removes its vault rows and files", async () => {
  const createdUserIds = [];
  try {
    const user = await signUp(createdUserIds, "subjcascade");
    const subject = await addSubject(user.token, "Cascade");
    const file = await addFile(user.token, `${MARK}-c1.txt`, { subjectId: String(subject.id) });
    await addLink(user.token, { subjectId: subject.id }, "CL");
    assert.ok(onDisk(file));

    const del = await api(user.token, "delete", `/api/subjects/${subject.id}`);
    assert.equal(del.status, 200);
    assert.ok(!onDisk(file), "file removed");

    const rows = await pool.query(
      "SELECT count(*)::int AS n FROM subject_resources WHERE user_id = $1",
      [user.id]
    );
    assert.equal(rows.rows[0].n, 0);
    assert.deepEqual((await listVault(user.token)).items, []);
  } finally {
    removeUserFiles(createdUserIds);
    await cleanupUsers(createdUserIds);
  }
});

after(() => pool.end());
