import dotenv from "dotenv";
import { connectToDB } from "./src/db/db.js";
import mongoose from "mongoose";
import { monitoringScheduler } from "./src/services/monitoring-scheduler.service.js";
dotenv.config();

const { default: app } = await import("./src/app.js");

try {
  await connectToDB();
  await monitoringScheduler.start();
  const PORT = process.env.PORT || 3000;
  const server = app.listen(PORT, () => {
    console.log(`Server is running on port http://localhost:${PORT}`);
  });
  const shutdown = () => {
    monitoringScheduler.stop();
    server.close(() => {
      mongoose.disconnect().finally(() => {
        process.exitCode = 0;
      });
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch {
  console.error("Server startup aborted because MongoDB is unavailable");
  process.exitCode = 1;
}
