const fs = require("fs");
const path = require("path");

const User = require("../models/User");
const Message = require("../models/Message");
const FriendRequest = require("../models/FriendRequest");

const uploadsRoot = path.join(__dirname, "..", "uploads");
const ONE_HOUR_MS = 60 * 60 * 1000;

// Deletes a file under /uploads, and refuses anything outside that folder.
function removeUploadedFile(urlPath) {
  if (!urlPath || !urlPath.startsWith("/uploads/")) return;

  const fullPath = path.join(uploadsRoot, urlPath.slice("/uploads/".length));

  if (!fullPath.startsWith(uploadsRoot + path.sep)) return;

  fs.unlink(fullPath, () => {});
}

// Deletes accounts that never verified their email within their 24-hour window.
// Only accounts with a verificationDeadline are affected, so accounts created
// before the verification feature existed are never deleted.
async function deleteExpiredUnverifiedAccounts() {
  const expired = await User.find({
    isEmailVerified: { $ne: true },
    verificationDeadline: { $lt: new Date() }
  })
    .select("_id profilePicture")
    .lean();

  if (expired.length === 0) return 0;

  const ids = expired.map((user) => user._id);
  const involvesExpired = {
    $or: [{ sender: { $in: ids } }, { receiver: { $in: ids } }]
  };

  const imageMessages = await Message.find({
    ...involvesExpired,
    imageUrl: { $ne: null }
  })
    .select("imageUrl")
    .lean();

  imageMessages.forEach((message) => removeUploadedFile(message.imageUrl));

  await Message.deleteMany(involvesExpired);
  await FriendRequest.deleteMany(involvesExpired);

  expired.forEach((user) => removeUploadedFile(user.profilePicture));

  await User.deleteMany({ _id: { $in: ids } });

  return ids.length;
}

async function runCleanup() {
  try {
    const count = await deleteExpiredUnverifiedAccounts();

    if (count > 0) {
      console.log(`Cleanup: deleted ${count} unverified account(s)`);
    }
  } catch (error) {
    console.error("Cleanup error:", error);
  }
}

// Runs shortly after startup, then every hour while the server is awake.
function startCleanupJob() {
  setTimeout(runCleanup, 10 * 1000);
  setInterval(runCleanup, ONE_HOUR_MS);
}

module.exports = { startCleanupJob, deleteExpiredUnverifiedAccounts };