const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },

    password: {
      type: String,
      required: true
    },

    dob: {
      type: Date,
      required: true
    },

    gender: {
      type: String,
      required: true,
      enum: ["Male", "Female", "Other", "Prefer not to say"]
    },

    // ---------- Email verification ----------

    isEmailVerified: {
      type: Boolean,
      default: false
    },

    // Unverified accounts are deleted after this time.
    // It is set explicitly in the register route. There is deliberately
    // no schema default: accounts created before this update have no
    // deadline, so the cleanup job never touches them.
    verificationDeadline: {
      type: Date
    },

    // Only a SHA-256 hash of the emailed token is stored.
    emailVerificationTokenHash: {
      type: String,
      select: false
    },

    emailVerificationTokenExpires: {
      type: Date,
      select: false
    },

    // ---------- Profile picture ----------

    profilePicture: {
      type: String,
      default: ""
    },

    // ---------- Terms & Privacy ----------

    termsAcceptedAt: {
      type: Date
    },

    termsVersion: {
      type: String
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("User", userSchema);