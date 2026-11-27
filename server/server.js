require("dotenv").config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const connectDB = require("./config/db");
const userRoutes = require("./routes/userRoutes");
const messageRoutes = require("./routes/messageRoutes");
const Message = require("./models/Message");
const User = require("./models/User");
const friendRoutes = require("./routes/friendRoutes");
const app = express();
const onlineUsers = new Set();

connectDB();

app.use(cors());
app.use(express.json());
app.use("/api/friends", friendRoutes);
// Image upload configuration
const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
app.use("/uploads", express.static(uploadDir));

const storage = multer.diskStorage({
    destination: (req, file, callback) => {
        callback(null, uploadDir);
    },
    filename: (req, file, callback) => {
        const extensions = {
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
            "image/gif": ".gif"
        };

        const extension = extensions[file.mimetype];
        callback(null, `${crypto.randomUUID()}${extension || ""}`);
    }
});

const imageUpload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024
    },
    fileFilter: (req, file, callback) => {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif"
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return callback(
                new Error(
                    "Only JPG, PNG, WEBP, and GIF images are allowed."
                )
            );
        }

        callback(null, true);
    }
});

// REST API routes
app.use("/api/users", userRoutes);
app.use("/api/messages", messageRoutes);

app.get("/", (req, res) => {
    res.send("Chat Server Running");
});

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    transports: ["polling", "websocket"]
});

// Authenticated image upload
app.post(
    "/api/messages/image",
    (req, res, next) => {
        try {
            const authHeader = req.headers.authorization;

            if (
                !authHeader ||
                !authHeader.startsWith("Bearer ")
            ) {
                return res.status(401).json({
                    message: "Authentication required."
                });
            }

            const token = authHeader.slice(7);
            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            if (!decoded.id) {
                return res.status(401).json({
                    message: "Invalid authentication token."
                });
            }

            req.user = decoded;
            next();
        } catch (error) {
            return res.status(401).json({
                message: "Invalid or expired token."
            });
        }
    },
    (req, res, next) => {
        imageUpload.single("image")(req, res, (error) => {
            if (error) {
                const message =
                    error.code === "LIMIT_FILE_SIZE"
                        ? "Image must be 5 MB or smaller."
                        : error.message || "Image upload failed.";

                return res.status(400).json({ message });
            }

            next();
        });
    },
    async (req, res) => {
        try {
            const { receiver } = req.body;

            if (!receiver || !req.file) {
                if (req.file) {
                    fs.unlink(req.file.path, () => {});
                }

                return res.status(400).json({
                    message: "Receiver and image are required."
                });
            }

            if (!/^[a-f\d]{24}$/i.test(receiver)) {
                fs.unlink(req.file.path, () => {});

                return res.status(400).json({
                    message: "Invalid receiver ID."
                });
            }

            const receiverUser = await User.findById(receiver);

            if (!receiverUser) {
                fs.unlink(req.file.path, () => {});

                return res.status(404).json({
                    message: "Receiver not found."
                });
            }

            const newMessage = await Message.create({
                sender: req.user.id,
                receiver,
                message: "Image",
                messageType: "image",
                imageUrl: `/uploads/${req.file.filename}`,
                status: "sent"
            });

            const messageData = {
                _id: newMessage._id.toString(),
                sender: newMessage.sender.toString(),
                senderUsername: req.user.username,
                receiver: newMessage.receiver.toString(),
                message: newMessage.message,
                messageType: newMessage.messageType,
                imageUrl: newMessage.imageUrl,
                status: newMessage.status,
                createdAt: newMessage.createdAt,
                isEdited: false,
                isDeleted: false,
                isPinned: false,
                pinnedAt: null,
                pinnedBy: null
            };

            io.to(newMessage.receiver.toString()).emit(
                "newMessage",
                messageData
            );

            return res.status(201).json({
                message: "Image sent successfully.",
                data: messageData
            });
        } catch (error) {
            console.error("Image message error:", error);

            if (req.file) {
                fs.unlink(req.file.path, () => {});
            }

            return res.status(500).json({
                message: "Could not send image."
            });
        }
    }
);

// Socket.IO JWT authentication
io.use((socket, next) => {
    try {
        const token = socket.handshake.auth.token;

        if (!token) {
            return next(
                new Error("Authentication token required")
            );
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        if (!decoded.id) {
            return next(new Error("Invalid authentication token"));
        }

        socket.user = decoded;
        next();
    } catch (error) {
        console.error(
            "Socket authentication failed:",
            error.message
        );

        next(new Error("Invalid or expired token"));
    }
});

io.on("connection", async (socket) => {
    const userId = socket.user.id.toString();

    console.log(
        "Authenticated user connected:",
        socket.user.username
    );
    console.log("User ID:", userId);
    console.log("Socket ID:", socket.id);

    socket.join(userId);

    // Initial unread message counts
    try {
        const unreadMessages = await Message.find({
            receiver: userId,
            status: { $ne: "read" },
            isDeleted: { $ne: true }
        })
            .select("sender")
            .lean();

        const unreadCounts = {};

        unreadMessages.forEach((message) => {
            const senderId = message.sender.toString();
            unreadCounts[senderId] =
                (unreadCounts[senderId] || 0) + 1;
        });

        socket.emit("unreadCounts", unreadCounts);
    } catch (error) {
        console.error("Unread count error:", error);
    }

    onlineUsers.add(userId);

    io.emit("onlineUsers", {
        users: Array.from(onlineUsers)
    });

    socket.broadcast.emit("userOnline", { userId });

    socket.on("testMessage", (message) => {
        socket.emit("testResponse", {
            message,
            user: socket.user.username
        });
    });

    // Typing indicator
    socket.on("typingStart", (data) => {
        const receiver = data?.receiver;

        if (!receiver || !/^[a-f\d]{24}$/i.test(receiver)) {
            return;
        }

        socket.to(receiver).emit("userTyping", {
            userId,
            username: socket.user.username
        });
    });

    socket.on("typingStop", (data) => {
        const receiver = data?.receiver;

        if (!receiver || !/^[a-f\d]{24}$/i.test(receiver)) {
            return;
        }

        socket.to(receiver).emit("userStoppedTyping", {
            userId,
            username: socket.user.username
        });
    });

    // Send text message, optionally as a reply
    socket.on("sendMessage", async (data) => {
        try {
            const { receiver, message, replyTo } = data || {};

            if (
                !receiver ||
                !/^[a-f\d]{24}$/i.test(receiver) ||
                typeof message !== "string" ||
                !message.trim()
            ) {
                socket.emit("messageError", {
                    message: "A valid receiver and message are required."
                });
                return;
            }

            const cleanMessage = message.trim();

            if (cleanMessage.length > 5000) {
                socket.emit("messageError", {
                    message: "Messages cannot exceed 5000 characters."
                });
                return;
            }

            const receiverUser = await User.findById(receiver);

            if (!receiverUser) {
                socket.emit("messageError", {
                    message: "Receiver not found."
                });
                return;
            }

            let originalMessage = null;
            let replyToPreview = null;

            if (replyTo) {
                if (!/^[a-f\d]{24}$/i.test(replyTo)) {
                    socket.emit("messageError", {
                        message: "Invalid reply message ID."
                    });
                    return;
                }

                originalMessage = await Message.findOne({
                    _id: replyTo,
                    $or: [
                        { sender: userId, receiver },
                        { sender: receiver, receiver: userId }
                    ]
                });

                if (!originalMessage) {
                    socket.emit("messageError", {
                        message: "Reply target not found in this conversation."
                    });
                    return;
                }

                if (originalMessage.isDeleted) {
                    replyToPreview = "This message was deleted.";
                } else if (originalMessage.messageType === "image") {
                    replyToPreview = "Image";
                } else {
                    replyToPreview =
                        (originalMessage.message || "").slice(0, 300);
                }
            }

            const newMessage = await Message.create({
                sender: userId,
                receiver,
                message: cleanMessage,
                messageType: "text",
                status: "sent",
                replyTo: originalMessage?._id || null,
                replyToPreview
            });

            const messageData = {
                _id: newMessage._id.toString(),
                sender: userId,
                senderUsername: socket.user.username,
                receiver: receiver.toString(),
                message: newMessage.message,
                messageType: newMessage.messageType,
                imageUrl: newMessage.imageUrl || null,
                status: newMessage.status,
                createdAt: newMessage.createdAt,
                isEdited: newMessage.isEdited || false,
                isDeleted: newMessage.isDeleted || false,
                replyTo: newMessage.replyTo
                    ? newMessage.replyTo.toString()
                    : null,
                replyToPreview: newMessage.replyToPreview || null,
                isPinned: false,
                pinnedAt: null,
                pinnedBy: null
            };

            io.to(receiver.toString()).emit(
                "newMessage",
                messageData
            );

            socket.emit("messageSent", messageData);
        } catch (error) {
            console.error("Socket message error:", error);

            socket.emit("messageError", {
                message: "Server error while sending message."
            });
        }
    });

    // Delivered receipt
    socket.on("messageDelivered", async (data) => {
        try {
            const { messageId } = data || {};

            if (!messageId || !/^[a-f\d]{24}$/i.test(messageId)) {
                return;
            }

            const message = await Message.findOneAndUpdate(
                {
                    _id: messageId,
                    receiver: userId,
                    status: "sent"
                },
                { status: "delivered" },
                { new: true }
            );

            if (!message) return;

            io.to(message.sender.toString()).emit(
                "messageDelivered",
                {
                    messageId: message._id.toString(),
                    status: message.status
                }
            );
        } catch (error) {
            console.error("Message delivery error:", error);
        }
    });

    // Read receipt
    socket.on("messageRead", async (data) => {
        try {
            const { messageId } = data || {};

            if (!messageId || !/^[a-f\d]{24}$/i.test(messageId)) {
                return;
            }

            const message = await Message.findOneAndUpdate(
                {
                    _id: messageId,
                    receiver: userId,
                    status: { $in: ["sent", "delivered"] }
                },
                { status: "read" },
                { new: true }
            );

            if (!message) return;

            io.to(message.sender.toString()).emit(
                "messageRead",
                {
                    messageId: message._id.toString(),
                    status: message.status
                }
            );
        } catch (error) {
            console.error("Message read error:", error);
        }
    });

    // Edit message
    socket.on("editMessage", async (data) => {
        try {
            const { messageId, newMessage } = data || {};

            if (
                !messageId ||
                !/^[a-f\d]{24}$/i.test(messageId) ||
                typeof newMessage !== "string" ||
                !newMessage.trim()
            ) {
                socket.emit("messageError", {
                    message: "A valid message ID and new message are required."
                });
                return;
            }

            const updatedText = newMessage.trim();

            if (updatedText.length > 5000) {
                socket.emit("messageError", {
                    message: "Messages cannot exceed 5000 characters."
                });
                return;
            }

            const message = await Message.findOne({
                _id: messageId,
                sender: userId,
                isDeleted: { $ne: true },
                messageType: { $ne: "image" }
            });

            if (!message) {
                socket.emit("messageError", {
                    message: "Message not found or you cannot edit it."
                });
                return;
            }

            message.message = updatedText;
            message.isEdited = true;
            message.editedAt = new Date();

            await message.save();

            const updateData = {
                messageId: message._id.toString(),
                sender: message.sender.toString(),
                receiver: message.receiver.toString(),
                message: message.message,
                isEdited: message.isEdited,
                editedAt: message.editedAt
            };

            io.to(message.sender.toString())
                .to(message.receiver.toString())
                .emit("messageEdited", updateData);
        } catch (error) {
            console.error("Edit message error:", error);

            socket.emit("messageError", {
                message: "Could not edit the message."
            });
        }
    });

    // Delete message
    socket.on("deleteMessage", async (data) => {
        try {
            const { messageId } = data || {};

            if (!messageId || !/^[a-f\d]{24}$/i.test(messageId)) {
                socket.emit("messageError", {
                    message: "A valid message ID is required."
                });
                return;
            }

            const message = await Message.findOne({
                _id: messageId,
                sender: userId,
                isDeleted: { $ne: true }
            });

            if (!message) {
                socket.emit("messageError", {
                    message: "Message not found or you cannot delete it."
                });
                return;
            }

            message.message = "This message was deleted.";
            message.isDeleted = true;
            message.imageUrl = null;
            message.isPinned = false;
            message.pinnedAt = null;
            message.pinnedBy = null;

            await message.save();

            const deleteData = {
                messageId: message._id.toString(),
                sender: message.sender.toString(),
                receiver: message.receiver.toString(),
                message: message.message,
                isDeleted: true
            };

            io.to(message.sender.toString())
                .to(message.receiver.toString())
                .emit("messageDeleted", deleteData);
        } catch (error) {
            console.error("Delete message error:", error);

            socket.emit("messageError", {
                message: "Could not delete the message."
            });
        }
    });

    // Phase 24: pin or unpin a message
    socket.on("togglePinMessage", async (data) => {
        try {
            const { messageId, isPinned } = data || {};

            if (
                !messageId ||
                !/^[a-f\d]{24}$/i.test(messageId) ||
                typeof isPinned !== "boolean"
            ) {
                socket.emit("messageError", {
                    message: "A valid message ID and pin state are required."
                });
                return;
            }

            const message = await Message.findOne({
                _id: messageId,
                $or: [
                    { sender: userId },
                    { receiver: userId }
                ],
                isDeleted: { $ne: true }
            });

            if (!message) {
                socket.emit("messageError", {
                    message: "Message not found or you cannot pin it."
                });
                return;
            }

            message.isPinned = isPinned;
            message.pinnedAt = isPinned ? new Date() : null;
            message.pinnedBy = isPinned ? userId : null;

            await message.save();

            const pinData = {
                messageId: message._id.toString(),
                sender: message.sender.toString(),
                receiver: message.receiver.toString(),
                isPinned: message.isPinned,
                pinnedAt: message.pinnedAt,
                pinnedBy: message.pinnedBy
                    ? message.pinnedBy.toString()
                    : null
            };

            io.to(message.sender.toString())
                .to(message.receiver.toString())
                .emit("messagePinUpdated", pinData);
        } catch (error) {
            console.error("Pin message error:", error);

            socket.emit("messageError", {
                message: "Could not update the pin status."
            });
        }
    });

    socket.on("disconnect", () => {
        onlineUsers.delete(userId);

        console.log("User disconnected:", socket.user.username);

        socket.broadcast.emit("userOffline", { userId });

        io.emit("onlineUsers", {
            users: Array.from(onlineUsers)
        });
    });
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`Server Running on Port ${PORT}`);
});