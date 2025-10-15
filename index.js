const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const { paymentMiddleware } = require("x402-express");
const https = require("https");

// Dummy middleware to simulate a payment check
function dummyPaymentMiddleware(price = "$0.01") {
  return (req, res, next) => {
    console.log(`[DummyPayment] Simulated charge of ${price} for scheduling`);
    // You could even "deduct" from walletState if you want
    if (walletState.balance < parseFloat(req.body.amount || 0)) {
      return res.status(402).json({ 
        error: "Insufficient balance (dummy)", 
        code: "DUMMY_PAYMENT_REQUIRED" 
      });
    }
    next();
  };
}


const app = express();
app.use(cors());
app.use(bodyParser.json());

// In-memory store
const schedules = [];
const walletState = { balance: 1000, history: [] };

function sendPayment(recipient, amount) {
  if (walletState.balance < amount) throw new Error("Insufficient balance");
  walletState.balance -= amount;
  const txId = "0x" + Math.random().toString(16).slice(2).padEnd(64, "0");
  const timestamp = new Date().toISOString();
  const receipt = { txId, recipient, amount, timestamp };
  walletState.history.push(receipt);
  console.log(`[Payment] Sent $${amount} to ${recipient}`);
  return receipt;
}

// Public endpoints
app.get("/api/schedules", (req, res) => res.json({ schedules }));
app.get("/api/wallet", (req, res) => res.json(walletState));

/**
 * GET /api/coinbase-wallet
 *
 * Fetches real-time wallet information from the Coinbase API. To use this
 * endpoint you must set the `COINBASE_API_KEY` environment variable to
 * a valid API key for the Coinbase API. Optionally, you can set
 * `COINBASE_WALLET_ENDPOINT` to override the default path (`/v2/accounts`).
 *
 * On success the response from Coinbase is returned directly. If the
 * API key is missing or the request fails, an error is returned.
 */
app.get("/api/coinbase-wallet", (req, res) => {
  const apiKey = process.env.COINBASE_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Coinbase API key not configured" });
  }
  const endpoint = process.env.COINBASE_WALLET_ENDPOINT || "/v2/accounts";
  const options = {
    hostname: "api.coinbase.com",
    path: endpoint,
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "CB-VERSION": "2023-12-24"
    }
  };
  const request = https.request(options, (resp) => {
    let data = "";
    resp.on("data", (chunk) => (data += chunk));
    resp.on("end", () => {
      try {
        const json = JSON.parse(data);
        return res.json(json);
      } catch (err) {
        return res.status(502).json({ error: "Failed to parse Coinbase response", detail: err.message });
      }
    });
  });
  request.on("error", (err) => {
    return res.status(502).json({ error: "Failed to fetch data from Coinbase", detail: err.message });
  });
  request.end();
});



// // Protect /api/schedule with x402 paywall
// app.post(
//   "/api/schedule",
//   paymentMiddleware(
//     "x9cfba90c83135d60AB7b160641c18d668821E1B7", // Replace with your real CDP wallet address
//     {
//       "/api/schedule": {
//         price: "$0.01", // charge 1 cent per schedule
//         network: "base-sepolia"
//       }
//     },
//     {
//       url: "https://x402.org/facilitator"
//     }
//   ),
//   (req, res) => {
//     const { recipient, amount, condition } = req.body;
//     if (!recipient || !amount || !condition)
//       return res.status(400).json({ error: "Recipient, amount, condition required" });

//     const id = schedules.length + 1;
//     const schedule = {
//       id,
//       recipient,
//       amount: parseFloat(amount),
//       condition,
//       createdAt: new Date().toISOString(),
//       status: "scheduled"
//     };
//     schedules.push(schedule);
//     res.json(schedule);
//   }
// );





// Use dummy middleware for demo, swap with real paymentMiddleware when ready
// app.post("/api/schedule", dummyPaymentMiddleware("$0.01"), (req, res) => {
//   const { recipient, amount, condition } = req.body;
//   if (!recipient || !amount || !condition)
//     return res.status(400).json({ error: "Recipient, amount, condition required" });

//   const id = schedules.length + 1;
//   const schedule = {
//     id,
//     recipient,
//     amount: parseFloat(amount),
//     condition,
//     createdAt: new Date().toISOString(),
//     status: "scheduled"
//   };
//   schedules.push(schedule);
//   res.json(schedule);
// });





// Protect /api/schedule with x402 paywall - WITH ERROR HANDLING
app.post("/api/schedule", (req, res, next) => {
  try {
    // Fix 1: Use valid Ethereum address (add "0x" prefix and proper checksum)
    const validWalletAddress = "0x742d35Cc6635C0532925a3b8D0d5B1C8F0f82b69"; // Replace with your real address
    
    // Fix 2: Wrap paymentMiddleware in try-catch
    const middleware = paymentMiddleware(
      validWalletAddress,
      {
        "/api/schedule": {
          price: "$0.01", // charge 1 cent per schedule
          network: "base-sepolia"
        }
      },
      {
        url: "https://x402.org/facilitator"
      }
    );
    
    // Fix 3: Handle middleware errors gracefully
    middleware(req, res, (err) => {
      if (err) {
        console.error("Payment middleware error:", err);
        return res.status(402).json({ 
          error: "Payment required", 
          message: err.message,
          code: "PAYMENT_REQUIRED"
        });
      }
      next(); // Continue to your original logic
    });
  } catch (error) {
    // Fix 4: Catch initialization errors
    console.error("Payment middleware initialization error:", error);
    res.status(500).json({ 
      error: "Payment system error", 
      message: error.message,
      code: "PAYMENT_SYSTEM_ERROR"
    });
  }
}, (req, res) => {
  // Your original schedule creation logic (unchanged)
  const { recipient, amount, condition } = req.body;
  if (!recipient || !amount || !condition)
    return res.status(400).json({ error: "Recipient, amount, condition required" });

  const id = schedules.length + 1;
  const schedule = {
    id,
    recipient,
    amount: parseFloat(amount),
    condition,
    createdAt: new Date().toISOString(),
    status: "scheduled"
  };
  schedules.push(schedule);
  res.json(schedule);
});
// Trigger endpoint (not paywalled for now)
app.post("/api/trigger", (req, res) => {
  const completed = [];
  schedules.forEach(s => {
    if (s.status === "scheduled") {
      try {
        const receipt = sendPayment(s.recipient, s.amount);
        s.status = "completed";
        s.completedAt = new Date().toISOString();
        s.transaction = receipt;
        completed.push(s);
      } catch (err) {
        s.status = "failed";
        s.error = err.message;
      }
    }
  });
  res.json({ completed, wallet: walletState });
});

app.use((error, req, res, next) => {
  console.error("Global error handler caught:", error);
  
  // Don't send error details in production
  const isDevelopment = process.env.NODE_ENV !== 'production';
  
  res.status(error.status || 500).json({
    error: "Internal server error",
    message: isDevelopment ? error.message : "Something went wrong",
    timestamp: new Date().toISOString(),
    ...(isDevelopment && { stack: error.stack })
  });
});

const port = process.env.PORT || 5000;
app.listen(port, () => console.log(`✅ Backend running on port ${port}`));