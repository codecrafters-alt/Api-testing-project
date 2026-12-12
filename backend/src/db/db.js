import mongoose from "mongoose";
export async function connectToDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected to MongoDB");
  } catch {
    console.error("Error connecting to MongoDB");
    throw new Error("MongoDB connection failed");
  }
}
