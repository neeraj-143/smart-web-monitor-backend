require("dotenv").config();

const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { createClient } = require("@supabase/supabase-js");

const app = express();

// CORS Configuration
app.use(cors({
  origin: process.env.NODE_ENV === 'production' 
    ? process.env.FRONTEND_URL 
    : 'http://localhost:3001',
  credentials: true
}));

app.use(express.json());

// Initialize Supabase
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

// ==========================================
// BASIC ROUTES
// ==========================================

app.get("/", (req, res) => {
  res.json({ message: "Smart Web Monitor API is running" });
});

app.get("/health", (req, res) => {
  res.json({ status: "Backend is running" });
});
// ==========================================
// AUTH ROUTES
// ==========================================

app.post("/auth/signup", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password
    });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.status(201).json({ user: { id: data.user.id, email: data.user.email } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      return res.status(400).json({ error: error.message });
    }

    res.status(200).json({ user: { id: data.user.id, email: data.user.email } });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// MONITOR ROUTES
// ==========================================

app.get("/monitor", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("monitors")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/monitor", async (req, res) => {
  try {
    const { url, interval = 300 } = req.body;

    if (!url) {
      return res.status(400).json({ error: "URL is required" });
    }

    try {
      new URL(url);
    } catch {
      return res.status(400).json({ error: "Invalid URL format" });
    }

    const { data, error } = await supabase
      .from("monitors")
      .insert([{ url, interval }])
      .select();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({ error: "URL already being monitored" });
      }
      throw error;
    }

    const monitor = data[0];
    checkAndLogWebsite(monitor.id, monitor.url);

    const intervalMs = interval * 1000;
    setInterval(() => {
      checkAndLogWebsite(monitor.id, monitor.url);
    }, intervalMs);

    res.status(201).json(monitor);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/monitor/:id/history", async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 50 } = req.query;

    const { data, error } = await supabase
      .from("monitor_logs")
      .select("*")
      .eq("monitor_id", id)
      .order("checked_at", { ascending: false })
      .limit(limit);

    if (error) throw error;
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete("/monitor/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const { error } = await supabase
      .from("monitors")
      .delete()
      .eq("id", id);

    if (error) throw error;
    res.json({ message: "Monitor deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// UTILITY FUNCTIONS
// ==========================================

async function checkAndLogWebsite(monitorId, url) {
  const startTime = Date.now();
  try {
    const response = await axios.get(url, { timeout: 10000 });
    const responseTime = Date.now() - startTime;

    await supabase.from("monitor_logs").insert([
      {
        monitor_id: monitorId,
        status: "UP",
        response_time: responseTime,
        checked_at: new Date().toISOString()
      }
    ]);

    console.log(`✓ ${url} is UP (${responseTime}ms)`);
  } catch (error) {
    const responseTime = Date.now() - startTime;

    await supabase.from("monitor_logs").insert([
      {
        monitor_id: monitorId,
        status: "DOWN",
        response_time: responseTime,
        checked_at: new Date().toISOString()
      }
    ]);

    console.log(`✗ ${url} is DOWN`);
  }
}

// ==========================================
// SERVER STARTUP
// ==========================================

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
  console.log(`*** SERVER STARTED ON PORT ${PORT} ***`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`Test it: curl http://localhost:${PORT}/health`);
});

server.on("error", (err) => {
  console.error("SERVER ERROR:", err);
  process.exit(1);
});

process.on("uncaughtException", (err) => {
  console.error("UNCAUGHT ERROR:", err);
  process.exit(1);
});