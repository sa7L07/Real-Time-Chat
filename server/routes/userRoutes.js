const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const multer = require("multer");

const User = require("../models/User");
const FriendRequest = require("../models/FriendRequest");
const protect = require("../Middleware/authMiddleware");
const { sendVerificationEmail } = require("../utils/mailer");

const router = express.Router();

// ==================== SETTINGS ====================

const VERIFY_WINDOW_MS = 24 * 60 * 60 * 1000;   // time to verify after registering
const RESEND_COOLDOWN_MS = 60 * 1000;           // minimum gap between verification emails
const CURRENT_TERMS_VERSION = "1.1";            // must match the version in the web page


// ==================== HELPERS ====================

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

// Creates a fresh verification token, stores only its hash, and emails the link.
async function issueVerificationEmail(user) {
    const clientUrl = (process.env.CLIENT_URL || "").replace(/\/+$/, "");

    if (!clientUrl) {
        throw new Error("CLIENT_URL is not set");
    }

    const token = crypto.randomBytes(32).toString("hex");

    // updateOne (not save) so old accounts are not rewritten with schema defaults
    await User.updateOne(
        { _id: user._id },
        {
            emailVerificationTokenHash: hashToken(token),
            emailVerificationTokenExpires: new Date(Date.now() + VERIFY_WINDOW_MS)
        }
    );

    await sendVerificationEmail(
        user.email,
        user.username,
        `${clientUrl}/?verify=${token}`
    );
}


// ---------- Profile picture upload setup ----------

const avatarDir = path.join(__dirname, "..", "uploads", "avatars");
fs.mkdirSync(avatarDir, { recursive: true });

const AVATAR_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp"
};

const avatarUpload = multer({
    storage: multer.diskStorage({
        destination: (req, file, callback) => callback(null, avatarDir),
        filename: (req, file, callback) => {
            callback(
                null,
                `${crypto.randomUUID()}${AVATAR_TYPES[file.mimetype] || ""}`
            );
        }
    }),
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (!AVATAR_TYPES[file.mimetype]) {
            return callback(new Error("Only JPG, PNG and WEBP images are allowed."));
        }

        callback(null, true);
    }
});

// Checks the real file contents, not just the type the browser claimed.
function hasImageSignature(filePath, mimetype) {
    const buffer = Buffer.alloc(12);
    const fd = fs.openSync(filePath, "r");

    try {
        fs.readSync(fd, buffer, 0, 12, 0);
    } finally {
        fs.closeSync(fd);
    }

    if (mimetype === "image/jpeg") {
        return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }

    if (mimetype === "image/png") {
        return buffer
            .subarray(0, 8)
            .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    }

    if (mimetype === "image/webp") {
        return (
            buffer.toString("ascii", 0, 4) === "RIFF" &&
            buffer.toString("ascii", 8, 12) === "WEBP"
        );
    }

    return false;
}

function removeAvatarFile(urlPath) {
    if (!urlPath || !urlPath.startsWith("/uploads/avatars/")) return;

    fs.unlink(path.join(avatarDir, path.basename(urlPath)), () => {});
}


// ==================== REGISTER ====================

router.post("/register", async (req, res) => {
    try {
        const { username, email, password, dob, gender } = req.body;

        if (!username || !email || !password || !dob || !gender) {
            return res.status(400).json({
                message: "All fields are required"
            });
        }

        const cleanUsername = username.trim().toLowerCase();
        const cleanEmail = email.trim().toLowerCase();

        if (cleanUsername.length < 3) {
            return res.status(400).json({
                message: "Username must contain at least 3 characters"
            });
        }

        // Password strength validation
        const strongPassword =
            /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

        if (!strongPassword.test(password)) {
            return res.status(400).json({
                message: "Password must be at least 8 characters and include uppercase, lowercase, number and special character"
            });
        }

        // Validate date of birth
        const birthDate = new Date(dob);

        if (isNaN(birthDate.getTime()) || birthDate >= new Date()) {
            return res.status(400).json({
                message: "Please enter a valid date of birth"
            });
        }

        const allowedGenders = [
            "Male",
            "Female",
            "Other",
            "Prefer not to say"
        ];

        if (!allowedGenders.includes(gender)) {
            return res.status(400).json({
                message: "Invalid gender selection"
            });
        }

        // Check duplicate username or email
        const existingUser = await User.findOne({
            $or: [
                { username: cleanUsername },
                { email: cleanEmail }
            ]
        });

        if (existingUser) {
            if (existingUser.username === cleanUsername) {
                return res.status(409).json({
                    message: "Username already taken"
                });
            }

            return res.status(409).json({
                message: "Email already registered"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const user = await User.create({
            username: cleanUsername,
            email: cleanEmail,
            password: hashedPassword,
            dob: birthDate,
            gender,
            isEmailVerified: false,
            verificationDeadline: new Date(Date.now() + VERIFY_WINDOW_MS)
        });

        // Send the verification email. A failure here must not undo the signup.
        let emailSent = true;

        try {
            await issueVerificationEmail(user);
        } catch (emailError) {
            emailSent = false;
            console.error("Verification email error:", emailError.message);
        }

        res.status(201).json({
            message: emailSent
                ? "Registration successful. Check your email to verify your account within 24 hours."
                : "Registration successful, but we couldn't send the verification email. Log in and use 'Send verification email' on your profile within 24 hours.",
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                dob: user.dob,
                gender: user.gender
            }
        });

    } catch (error) {
        console.error("Registration error:", error);

        // Handles duplicate database index errors
        if (error.code === 11000) {
            return res.status(409).json({
                message: "Username or email already exists"
            });
        }

        res.status(500).json({
            message: "Server error during registration"
        });
    }
});



// ==================== LOGIN ====================

router.post("/login", async (req, res) => {
    try {

        const { email, password } = req.body;

        if (
            typeof email !== "string" ||
            typeof password !== "string" ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }

        // Same cleaning as registration, so "Test@Gmail.com" still works
        const cleanEmail = email.trim().toLowerCase();

        const user = await User.findOne({ email: cleanEmail });

        if (!user) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        const passwordMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!passwordMatch) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        // Block accounts whose 24-hour verification window has passed
        if (
            !user.isEmailVerified &&
            user.verificationDeadline &&
            user.verificationDeadline < new Date()
        ) {
            return res.status(403).json({
                message: "This account wasn't verified within 24 hours and is being removed. Please register again."
            });
        }

        // Create JWT
        const token = jwt.sign(
            {
                id: user._id,
                username: user.username
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "1h"
            }
        );

        res.status(200).json({
            message: "Login successful",
            token: token,
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                isEmailVerified: user.isEmailVerified
            }
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Server error during login"
        });
    }
});


// ==================== PROTECTED PROFILE ====================

router.get("/profile", protect, async (req, res) => {
    try {

        const user = await User.findById(req.user.id)
            .select("-password");

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        res.status(200).json({
            message: "Protected profile accessed successfully",
            user: user
        });

    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Server error"
        });
    }
});


// ==================== EMAIL VERIFICATION ====================

// Send (or resend) the verification email
router.post("/send-verification", protect, async (req, res) => {
    try {
        const user = await User.findById(req.user.id)
            .select("+emailVerificationTokenExpires");

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        if (user.isEmailVerified) {
            return res.status(400).json({
                message: "Your email is already verified."
            });
        }

        if (user.verificationDeadline && user.verificationDeadline < new Date()) {
            return res.status(400).json({
                message: "The verification window has expired."
            });
        }

        // Server-side cooldown so nobody can spam emails
        if (user.emailVerificationTokenExpires) {
            const issuedAt =
                user.emailVerificationTokenExpires.getTime() - VERIFY_WINDOW_MS;
            const waitMs = RESEND_COOLDOWN_MS - (Date.now() - issuedAt);

            if (waitMs > 0) {
                return res.status(429).json({
                    message: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting another email.`
                });
            }
        }

        await issueVerificationEmail(user);

        res.status(200).json({
            message: `Verification email sent to ${user.email}. Check your inbox.`
        });

    } catch (error) {
        console.error("Send verification error:", error.message);

        res.status(500).json({
            message: "Could not send the verification email. Please try again later."
        });
    }
});

// The link in the email lands on the web page, which calls this route
router.get("/verify-email/:token", async (req, res) => {
    try {
        const { token } = req.params;

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(400).json({
                message: "Verification link is invalid or has expired."
            });
        }

        const now = new Date();

        const user = await User.findOneAndUpdate(
            {
                emailVerificationTokenHash: hashToken(token),
                emailVerificationTokenExpires: { $gt: now },
                $or: [
                    { verificationDeadline: { $exists: false } },
                    { verificationDeadline: null },
                    { verificationDeadline: { $gt: now } }
                ]
            },
            {
                $set: { isEmailVerified: true },
                $unset: {
                    verificationDeadline: "",
                    emailVerificationTokenHash: "",
                    emailVerificationTokenExpires: ""
                }
            },
            { new: true }
        );

        if (!user) {
            return res.status(400).json({
                message: "Verification link is invalid or has expired."
            });
        }

        res.status(200).json({
            message: "Email verified! You can now log in."
        });

    } catch (error) {
        console.error("Verify email error:", error);

        res.status(500).json({
            message: "Server error while verifying your email."
        });
    }
});


// ==================== TERMS & PRIVACY ====================

router.post("/accept-terms", protect, async (req, res) => {
    try {
        const { version } = req.body || {};

        if (version !== CURRENT_TERMS_VERSION) {
            return res.status(400).json({
                message: "These terms have been updated. Please reload the page and try again."
            });
        }

        const user = await User.findByIdAndUpdate(
            req.user.id,
            {
                termsAcceptedAt: new Date(),
                termsVersion: version
            },
            { new: true }
        ).select("termsAcceptedAt");

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        res.status(200).json({
            message: "Terms accepted",
            termsAcceptedAt: user.termsAcceptedAt
        });

    } catch (error) {
        console.error("Accept terms error:", error);

        res.status(500).json({
            message: "Server error while saving your acceptance."
        });
    }
});


// ==================== PROFILE PICTURE ====================

router.post("/profile-picture", protect, (req, res) => {
    avatarUpload.single("avatar")(req, res, async (uploadError) => {
        if (uploadError) {
            const message =
                uploadError.code === "LIMIT_FILE_SIZE"
                    ? "Photo must be 2 MB or smaller."
                    : uploadError.message || "Photo upload failed.";

            return res.status(400).json({ message });
        }

        if (!req.file) {
            return res.status(400).json({
                message: "Please choose a photo."
            });
        }

        try {
            if (!hasImageSignature(req.file.path, req.file.mimetype)) {
                fs.unlink(req.file.path, () => {});

                return res.status(400).json({
                    message: "That file isn't a valid image."
                });
            }

            const existing = await User.findById(req.user.id)
                .select("profilePicture")
                .lean();

            if (!existing) {
                fs.unlink(req.file.path, () => {});

                return res.status(404).json({ message: "User not found" });
            }

            const newPicture = `/uploads/avatars/${req.file.filename}`;

            await User.updateOne(
                { _id: req.user.id },
                { profilePicture: newPicture }
            );

            removeAvatarFile(existing.profilePicture);

            res.status(200).json({
                message: "Profile picture updated",
                profilePicture: newPicture
            });

        } catch (error) {
            console.error("Profile picture error:", error);

            fs.unlink(req.file.path, () => {});

            res.status(500).json({
                message: "Could not save your photo."
            });
        }
    });
});


// ==================== SEARCH USERS ====================

router.get("/", protect, async (req, res) => {
    try {
        const search = (req.query.search || "").trim();

        // Return no users if search is empty
        if (!search) {
            return res.status(200).json({
                message: "Enter a username to search",
                data: []
            });
        }

        // Escape special regex characters
        const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        // Emails are private, so they are not returned in search results
        const users = await User.find({
            _id: { $ne: req.user.id },
            username: { $regex: safeSearch, $options: "i" }
        })
        .select("_id username profilePicture")
        .sort({ username: 1 })
        .limit(20);

        res.status(200).json({
            message: "Users retrieved successfully",
            data: users
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            message: "Server error while searching users"
        });
    }
});


// ==================== FRIEND PROFILE ====================
// Keep this below the routes above so "/profile" is matched first.

router.get("/:id/profile", protect, async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }

        // Only friends (or yourself) may view a profile
        if (id !== req.user.id.toString()) {
            const friendship = await FriendRequest.findOne({
                status: "accepted",
                $or: [
                    { sender: req.user.id, receiver: id },
                    { sender: id, receiver: req.user.id }
                ]
            });

            if (!friendship) {
                return res.status(403).json({
                    message: "You can only view the profiles of your friends."
                });
            }
        }

        const user = await User.findById(id)
            .select("username dob gender profilePicture");

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        res.status(200).json({ user });

    } catch (error) {
        console.error("Friend profile error:", error);

        res.status(500).json({
            message: "Server error"
        });
    }
});


module.exports = router;