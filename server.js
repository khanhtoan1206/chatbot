const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// File upload config
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = './uploads';
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

app.use(express.json());
app.use(express.static('.'));
app.use('/uploads', express.static('uploads'));

// File upload endpoint
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  res.json({
    filename: req.file.filename,
    originalname: req.file.originalname,
    size: req.file.size,
    mimetype: req.file.mimetype,
    url: `/uploads/${req.file.filename}`
  });
});

// In-memory rooms & users
const rooms = {};
const users = {};

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('join', ({ username, room }) => {
    socket.join(room);
    users[socket.id] = { username, room };
    if (!rooms[room]) rooms[room] = [];
    rooms[room].push({ id: socket.id, username });
    io.to(room).emit('user-joined', { username, users: rooms[room] });
  });

  socket.on('message', (data) => {
    const user = users[socket.id];
    if (!user) return;
    const msg = {
      id: Date.now(),
      sender: user.username,
      senderId: socket.id,
      text: data.text,
      file: data.file || null,
      type: data.type || 'text',
      timestamp: new Date().toISOString(),
      room: data.room
    };
    io.to(data.room).emit('message', msg);
  });

  // WebRTC Signaling
  socket.on('call-user', ({ to, from, signal, callType }) => {
    io.to(to).emit('incoming-call', { from, signal, callType, fromId: socket.id });
  });

  socket.on('call-accepted', ({ to, signal }) => {
    io.to(to).emit('call-accepted', { signal, from: socket.id });
  });

  socket.on('call-rejected', ({ to }) => {
    io.to(to).emit('call-rejected');
  });

  socket.on('end-call', ({ to }) => {
    io.to(to).emit('call-ended');
  });

  socket.on('ice-candidate', ({ to, candidate }) => {
    io.to(to).emit('ice-candidate', { candidate, from: socket.id });
  });

  socket.on('typing', ({ room, username }) => {
    socket.to(room).emit('typing', { username });
  });

  socket.on('stop-typing', ({ room }) => {
    socket.to(room).emit('stop-typing');
  });

  socket.on('disconnect', () => {
    const user = users[socket.id];
    if (user && rooms[user.room]) {
      rooms[user.room] = rooms[user.room].filter(u => u.id !== socket.id);
      io.to(user.room).emit('user-left', { username: user.username, users: rooms[user.room] });
    }
    delete users[socket.id];
    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Crust & Goal server running on http://localhost:${PORT}`);
});