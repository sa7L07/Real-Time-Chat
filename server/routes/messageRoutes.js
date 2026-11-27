const express = require("express");
const Message = require("../models/Message");
const User = require("../models/User");
const protect = require("../middleware/authMiddleware");

const router = express.Router();


// ================================
// SEND MESSAGE
// ================================

router.post("/", protect, async (req, res) => {

    try {

        const { receiver, message } = req.body;

        // Check required fields
        if (!receiver || !message) {
            return res.status(400).json({
                message: "Receiver and message are required"
            });
        }


        // Check if receiver exists
        const receiverUser = await User.findById(receiver);

        if (!receiverUser) {
            return res.status(404).json({
                message: "Receiver not found"
            });
        }


        // Create message
        const newMessage = await Message.create({
            sender: req.user.id,
            receiver: receiver,
            message: message
        });


        // Return created message
        res.status(201).json({
            message: "Message sent successfully",
            data: newMessage
        });


    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Server error while sending message"
        });

    }

});


// ================================
// GET CHAT MESSAGES
// ================================

router.get("/:userId", protect, async (req, res) => {

    try {

        const otherUserId = req.params.userId;

        const currentUserId = req.user.id;


        const messages = await Message.find({
            $or: [
                {
                    sender: currentUserId,
                    receiver: otherUserId
                },
                {
                    sender: otherUserId,
                    receiver: currentUserId
                }
            ]
        })
        .sort({ createdAt: 1 });


        res.status(200).json({
            message: "Messages retrieved successfully",
            data: messages
        });


    } catch (error) {

        console.error(error);

        res.status(500).json({
            message: "Server error while retrieving messages"
        });

    }

});


module.exports = router;