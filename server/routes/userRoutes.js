const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const protect = require("../Middleware/authMiddleware");

const router = express.Router();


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
            gender
        });

        res.status(201).json({
            message: "Registration successful",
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

        if (!email || !password) {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }

        const user = await User.findOne({ email });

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
                email: user.email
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


// ==================== EXPORT ====================

// ==================== GET ALL USERS ====================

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

        const users = await User.find({
            _id: { $ne: req.user.id },
            username: { $regex: safeSearch, $options: "i" }
        })
        .select("_id username email")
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

module.exports = router;