# Real-Time Chat Application

A full-stack real-time messaging application built using **Node.js, Express.js, Socket.IO and MongoDB**.

## Overview

This project aims to provide users with a platform to communicate through real-time messaging. It uses Socket.IO for instant communication and MongoDB for storing user and message information.

## Technologies Used

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **Real-time Communication:** Socket.IO
- **Authentication:** JSON Web Tokens (JWT)
- **Password Security:** bcrypt
- **File Uploads:** Multer

## Features

- User registration and login
- Secure password hashing
- JWT-based authentication
- User search and discovery
- Real-time messaging
- Online and offline status
- Typing indicators
- Message delivery and read receipts
- Unread message counts
- Message editing and deletion
- Message replies
- Message pinning
- Image sharing
- Message reactions

## Project Structure

```text
Real-Time-Chat/
├── client/
├── server/
│   ├── config/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── uploads/
│   └── server.js
├── .env.example
├── .gitignore
├── package.json
└── package-lock.json
```

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/Real-Time-Chat-Application.git
```

### 2. Open the project folder

```bash
cd Real-Time-Chat-Application
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

Add your own MongoDB connection string and JWT secret:

```env
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
```

### 5. Start the backend server

```bash
node server/server.js
```

### 6. Open the frontend

Open the frontend HTML file using VS Code Live Server, if that is how the client is configured.

## Project Status

The application has several implemented messaging and real-time communication features. Development and testing are ongoing.

## Future Enhancements

- NLP-based message processing
- Improved user interface and experience
- Additional messaging features
- Further security and performance improvements

## Author

Developed as an academic project for learning full-stack application development.

---

**Note:** This project is intended for educational purposes and is still under development.