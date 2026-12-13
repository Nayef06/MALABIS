import assert from "node:assert/strict";
import test from "node:test";
import { useTestApp } from "../test-support/app.mjs";
import { User } from "../src/models/user.mjs";
import { ClothingItem } from "../src/models/clothingItem.mjs";
import cloudinary from "../src/utils/cloudinary.mjs";
import { MAX_UPLOADED_IMAGES } from "../src/utils/helpers.mjs";
import { CLOUDINARY_ENV, setEnvironment } from "../test-support/environment.mjs";
import { asId, deferred, imageForm } from "../test-support/fixtures.mjs";

const { users, clothingItems, request, createAccount } = useTestApp();

test("upload reservations enforce concurrency limits and release expired slots", async (t) => {
  setEnvironment(t, CLOUDINARY_ENV);
  const { cookie, user: owner } = await createAccount("upload-quota-account");
  const userUpdates = t.mock.method(User, "findByIdAndUpdate");
  owner.uploadedImageIds = Array.from({ length: MAX_UPLOADED_IMAGES - 1 }, (_, i) => `existing-${i}`);
  const gate = deferred();
  const processing = deferred();
  let uploads = 0;
  t.mock.method(cloudinary.uploader, "upload", async () => {
    uploads += 1;
    processing.resolve();
    await gate.promise;
    return { secure_url: "https://example.com/photo.png", public_id: `uploaded-${uploads}` };
  });
  const upload = () => request("/api/clothing/upload", { method: "POST", cookie, body: imageForm() });
  const first = upload();
  try {
    await processing.promise;
    assert.equal(owner.uploadReservations.length, 1);
    assert.equal((await upload()).status, 409);
    gate.resolve();
    assert.equal((await first).status, 200);
    assert.equal(uploads, 1);
    assert.equal(owner.uploadedImageIds.length, MAX_UPLOADED_IMAGES);
    assert.equal(owner.uploadReservations.length, 0);
    assert.equal((await upload()).status, 409);
    owner.uploadedImageIds.pop();
    owner.uploadReservations.push({ _id: "expired", expiresAt: new Date(Date.now() - 1) });
    assert.equal((await upload()).status, 200);
    assert.equal(owner.uploadReservations.length, 0);
    assert.ok(userUpdates.mock.calls.every(({ arguments: [, update] }) => (
      !update.$pull?.uploadReservations?._id
    )), "Successful uploads should release their slot in the image tracking write");
  } finally {
    gate.resolve();
    await first;
  }
});

test("provider diagnostics and excessive decoded image sizes stay behind upload errors", async (t) => {
  setEnvironment(t, CLOUDINARY_ENV);
  const { cookie, user: owner } = await createAccount("upload-error-account");
  const upload = t.mock.method(cloudinary.uploader, "upload", async () => {
    throw new Error("private-provider-marker");
  });
  t.mock.method(console, "error", () => {});
  const oversized = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10000" height="10000"></svg>');
  for (const image of [{}, { buffer: oversized, type: "image/svg+xml" }]) {
    const response = await request("/api/clothing/upload", {
      method: "POST", cookie, body: imageForm({}, image),
    });
    assert.equal(response.status, 502);
    assert.equal(owner.uploadReservations.length, 0);
    assert.equal(response.data.error, "Could not upload this image. Please try another photo or try again later.");
    assert.ok(!JSON.stringify(response.data).includes("private-provider-marker"));
  }
  assert.equal(upload.mock.callCount(), 1);
});

test("upload requests reject non-images, unexpected files, oversized files, and missing images", async () => {
  const { cookie } = await createAccount("invalid-upload");
  const invalidUpload = imageForm({}, { buffer: Buffer.from("text"), type: "text/plain", filename: "item.txt" });
  const invalid = await request("/api/clothing/upload", { method: "POST", cookie, body: invalidUpload });
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.data, { error: "Only image files are allowed" });

  for (const path of ["/api/clothing", "/api/clothing/upload"]) {
    for (const fields of [["photo"], ["image", "image"]]) {
      const body = new FormData();
      for (const field of fields) body.append(field, new Blob(["image"], { type: "image/png" }), "item.png");
      const response = await request(path, { method: "POST", cookie, body });
      assert.equal(response.status, 400, `${path}: ${fields.join(", ")}`);
      assert.deepEqual(response.data, { error: "Upload a single image using the image field." });
    }
  }

  const oversized = await request("/api/clothing/upload", {
    method: "POST", cookie, body: imageForm({}, { buffer: new Uint8Array(5 * 1024 * 1024 + 1) }),
  });
  assert.equal(oversized.status, 413);
  assert.deepEqual(oversized.data, { error: "Image must be 5 MB or smaller." });

  const missing = await request("/api/clothing/upload", { method: "POST", cookie, body: new FormData() });
  assert.equal(missing.status, 400);
  assert.deepEqual(missing.data, { error: "No image file provided" });
});

async function multipartFixture(t) {
  setEnvironment(t, CLOUDINARY_ENV);
  t.mock.method(console, "error", () => {});
  const { cookie, user: owner } = await createAccount("multipart-owner");
  const inventoryBefore = owner.inventory.map(asId);
  const sizeBefore = clothingItems.size;
  const state = { mode: "success", uploaded: 0, cleanupUnavailable: false, destroyed: [] };
  const save = ClothingItem.prototype.save;
  const updateUser = User.findOneAndUpdate;

  t.mock.method(cloudinary.uploader, "upload", async (_dataUri, options) => {
    if (state.mode === "upload") throw new Error("Upload unavailable");
    assert.ok(options.transformation.some((step) => step.effect === "background_removal"));
    state.uploaded += 1;
    return {
      secure_url: `https://example.com/multipart-${state.uploaded}.png`,
      public_id: `malabis-clothing/multipart-${state.uploaded}`,
    };
  });
  t.mock.method(cloudinary.uploader, "destroy", async (publicId) => {
    state.destroyed.push(publicId);
    if (state.cleanupUnavailable) throw new Error("Cleanup unavailable");
    return { result: "ok" };
  });
  t.mock.method(ClothingItem.prototype, "save", async function saveItem() {
    if (state.mode === "save-before") throw new Error("Save unavailable");
    const document = await save.call(this);
    if (state.mode === "save-after") throw new Error("Save acknowledgment lost");
    if (state.mode === "account-deletion") owner.deletingAccount = true;
    return document;
  });
  t.mock.method(User, "findOneAndUpdate", async (query, update) => {
    if (update.$push?.inventory && state.mode === "attach-before") throw new Error("Inventory unavailable");
    const result = await updateUser(query, update);
    if (update.$push?.inventory && state.mode === "attach-after") throw new Error("Inventory acknowledgment lost");
    return result;
  });

  const createItem = (fields = {}) => request("/api/clothing", {
    method: "POST", cookie,
    body: imageForm({ name: "  Blue shirt  ", type: "shirt", color: "blue", removeBackground: "true", ...fields }),
  });
  return { cookie, owner, inventoryBefore, sizeBefore, state, createItem };
}

test("multipart item creation validates authentication and metadata before uploading", async (t) => {
  const { state, createItem } = await multipartFixture(t);
  const unauthenticated = await request("/api/clothing", { method: "POST", body: imageForm() });
  assert.equal(unauthenticated.status, 401);
  for (const fields of [{ type: "cape" }, { color: "pink" }, { name: " " }]) {
    assert.equal((await createItem(fields)).status, 400);
  }
  assert.equal(state.uploaded, 0);
});

for (const [failure, status] of [
  ["upload", 502],
  ["save-before", 500],
  ["save-after", 500],
  ["attach-before", 500],
  ["attach-after", 500],
  ["account-deletion", 401],
]) {
  test(`multipart item creation rolls back after ${failure} fails`, async (t) => {
    const { owner, inventoryBefore, sizeBefore, state, createItem } = await multipartFixture(t);
    state.mode = failure;
    assert.equal((await createItem()).status, status);
    assert.equal(clothingItems.size, sizeBefore);
    assert.deepEqual(owner.inventory.map(asId), inventoryBefore);
    assert.deepEqual(owner.uploadedImageIds, []);
    assert.deepEqual(state.destroyed, failure === "upload" ? [] : [`malabis-clothing/multipart-${state.uploaded}`]);
  });
}

test("multipart item creation can retry a failed save and uses the server's uploaded URL", async (t) => {
  const { owner, inventoryBefore, sizeBefore, state, createItem } = await multipartFixture(t);
  state.mode = "save-before";
  assert.equal((await createItem()).status, 500);
  state.mode = "success";
  const response = await createItem({ imageLink: "https://example.com/ignored.png" });
  assert.equal(response.status, 201);
  assert.equal(response.data.item.name, "Blue shirt");
  assert.equal(response.data.item.imageLink, `https://example.com/multipart-${state.uploaded}.png`);
  assert.equal(clothingItems.size, sizeBefore + 1);
  assert.deepEqual(owner.inventory.map(asId), [...inventoryBefore, response.data.item._id]);
  assert.deepEqual(owner.uploadedImageIds, [`malabis-clothing/multipart-${state.uploaded}`]);
});

test("failed multipart cleanup keeps the image tracked for account deletion to retry", async (t) => {
  const { cookie, owner, inventoryBefore, sizeBefore, state, createItem } = await multipartFixture(t);
  assert.equal((await createItem()).status, 201);
  state.mode = "save-before";
  state.cleanupUnavailable = true;
  assert.equal((await createItem()).status, 500);
  assert.equal(clothingItems.size, sizeBefore + 1);
  assert.equal(owner.inventory.length, inventoryBefore.length + 1);
  const failedImage = `malabis-clothing/multipart-${state.uploaded}`;
  assert.ok(owner.uploadedImageIds.includes(failedImage));
  state.cleanupUnavailable = false;
  const deletion = await request("/api/auth/account", {
    method: "DELETE", cookie, json: { currentPassword: "password123" },
  });
  assert.equal(deletion.status, 204);
  assert.equal(state.destroyed.filter((id) => id === failedImage).length, 2);
});

test("account deletion removes saved and unsaved uploads and can retry a provider failure", async (t) => {
  setEnvironment(t, CLOUDINARY_ENV);
  t.mock.method(console, "error", () => {});
  const destroyed = [];
  let uploaded = 0;
  let failSecondImage = true;
  t.mock.method(cloudinary.uploader, "upload", async () => {
    uploaded += 1;
    return {
      secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/malabis-clothing/photo-${uploaded}.png`,
      public_id: `malabis-clothing/photo-${uploaded}`,
    };
  });
  t.mock.method(cloudinary.uploader, "destroy", async (publicId, options) => {
    assert.deepEqual(options, { resource_type: "image", invalidate: true });
    destroyed.push(publicId);
    if (publicId === "malabis-clothing/photo-2" && failSecondImage) {
      throw new Error("Cloudinary unavailable");
    }
    return { result: destroyed.filter((id) => id === publicId).length > 1 ? "not found" : "ok" };
  });

  const { cookie, user: owner } = await createAccount("image-owner");

  for (let index = 0; index < 2; index += 1) {
    const body = imageForm();
    const upload = await request("/api/clothing/upload", { method: "POST", cookie, body });
    assert.equal(upload.status, 200);
    assert.equal(upload.data.publicId, `malabis-clothing/photo-${index + 1}`);
    if (index === 0) {
      const item = await request("/api/clothing", {
        method: "POST", cookie,
        json: { type: "shirt", color: "blue", name: "Uploaded shirt", imageLink: upload.data.imageUrl },
      });
      assert.equal(item.status, 201);
    }
  }

  assert.deepEqual(owner.uploadedImageIds, ["malabis-clothing/photo-1", "malabis-clothing/photo-2"]);
  owner.deletingAccount = true;
  owner.deletionStartedAt = new Date(Date.now() - 11 * 60 * 1000);

  let deletion = await request("/api/auth/account", { method: "DELETE", cookie, json: { currentPassword: "password123" } });
  assert.equal(deletion.status, 500);
  assert.equal(users.has(asId(owner)), true);
  assert.equal(owner.deletingAccount, false);
  assert.equal(owner.deletionStartedAt, null);
  assert.equal(clothingItems.has(asId(owner.inventory.at(-1))), true);

  failSecondImage = false;
  deletion = await request("/api/auth/account", { method: "DELETE", cookie, json: { currentPassword: "password123" } });
  assert.equal(deletion.status, 204);
  assert.equal(users.has(asId(owner)), false);
  assert.equal(clothingItems.has(asId(owner.inventory.at(-1))), false);
  assert.deepEqual(destroyed, [
    "malabis-clothing/photo-1", "malabis-clothing/photo-2",
    "malabis-clothing/photo-1", "malabis-clothing/photo-2",
  ]);
});
