const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();

const FriendRequest = require("../models/FriendRequest");
const User = require("../models/User");
const protect = require("../Middleware/authMiddleware");

// Send a friend request
router.post("/send/:userId", protect, async (req, res) => {
    try {
        const senderId = req.user.id;
        const receiverId = req.params.userId;

        if (!mongoose.Types.ObjectId.isValid(receiverId)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }

        if (senderId === receiverId) {
            return res.status(400).json({
                message: "You cannot add yourself"
            });
        }

        const receiver = await User.findById(receiverId);

        if (!receiver) {
            return res.status(404).json({ message: "User not found" });
        }

        const existing = await FriendRequest.findOne({
            $or: [
                { sender: senderId, receiver: receiverId },
                { sender: receiverId, receiver: senderId }
            ]
        });

        if (existing) {
            if (existing.status === "accepted") {
                return res.status(400).json({
                    message: "Already friends"
                });
            }

            if (existing.status === "pending") {
                if (existing.sender.toString() === receiverId) {
                    return res.status(400).json({
                        message: "This user has already sent you a request. Accept it from your requests."
                    });
                }

                return res.status(400).json({
                    message: "Friend request already sent"
                });
            }

            // Allow a new request after rejection
            existing.sender = senderId;
            existing.receiver = receiverId;
            existing.status = "pending";
            await existing.save();

            return res.status(201).json({
                message: "Friend request sent"
            });
        }

        await FriendRequest.create({
            sender: senderId,
            receiver: receiverId
        });

        res.status(201).json({
            message: "Friend request sent"
        });

    } catch (error) {
        console.error("Send friend request error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// View incoming friend requests
router.get("/requests", protect, async (req, res) => {
    try {
        const requests = await FriendRequest.find({
            receiver: req.user.id,
            status: "pending"
        })
        .populate("sender", "username")
        .sort({ createdAt: -1 });

        // Skip requests from accounts that no longer exist
        res.json(requests.filter(request => request.sender));

    } catch (error) {
        console.error("Get requests error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Accept a friend request
router.put("/accept/:requestId", protect, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
            return res.status(400).json({
                message: "Invalid request ID"
            });
        }

        const request = await FriendRequest.findOneAndUpdate(
            {
                _id: req.params.requestId,
                receiver: req.user.id,
                status: "pending"
            },
            { status: "accepted" },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                message: "Request not found"
            });
        }

        res.json({ message: "Friend request accepted" });

    } catch (error) {
        console.error("Accept request error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Reject a friend request
router.put("/reject/:requestId", protect, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.requestId)) {
            return res.status(400).json({
                message: "Invalid request ID"
            });
        }

        const request = await FriendRequest.findOneAndUpdate(
            {
                _id: req.params.requestId,
                receiver: req.user.id,
                status: "pending"
            },
            { status: "rejected" },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                message: "Request not found"
            });
        }

        res.json({ message: "Friend request rejected" });

    } catch (error) {
        console.error("Reject request error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

// Get accepted friends
router.get("/friends", protect, async (req, res) => {
    try {
        const friendships = await FriendRequest.find({
            status: "accepted",
            $or: [
                { sender: req.user.id },
                { receiver: req.user.id }
            ]
        }).populate("sender receiver", "username profilePicture");

        // A deleted account leaves a null here; skip it instead of crashing
        const friends = friendships
            .filter(friendship => friendship.sender && friendship.receiver)
            .map(friendship => {
                return friendship.sender._id.toString() === req.user.id
                    ? friendship.receiver
                    : friendship.sender;
            });

        res.json(friends);

    } catch (error) {
        console.error("Get friends error:", error);
        res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;