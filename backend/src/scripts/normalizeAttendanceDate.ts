import dotenv from 'dotenv';
import mongoose from 'mongoose';

dotenv.config();

/**
 * One-time migration for L3: normalize Attendance.date from Date objects to YYYY-MM-DD strings.
 */
const run = async () => {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required to run normalizeAttendanceDate.');
  }

  await mongoose.connect(mongoUri);
  const collection = mongoose.connection.collection('attendances');

  const cursor = collection.find({ date: { $type: 'date' } });
  let updated = 0;

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    if (!doc || !(doc.date instanceof Date)) continue;
    const normalized = doc.date.toISOString().slice(0, 10);
    await collection.updateOne({ _id: doc._id }, { $set: { date: normalized } });
    updated += 1;
  }

  console.log(`[Migration] Normalized ${updated} Attendance document(s) to YYYY-MM-DD date strings.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('[Migration] normalizeAttendanceDate failed:', error.message);
  await mongoose.disconnect();
  process.exit(1);
});
