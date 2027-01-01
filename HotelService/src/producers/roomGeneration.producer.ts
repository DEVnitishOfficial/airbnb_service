import { RoomGenerationJob } from "../dto/roomGeneration.dto";
import { roomGenerationQueue } from "../queues/roomGeneration.queue";

export const ROOM_GENERATION_PAYLOAD = "payload:room-generation";

export const addRoomGenerationJobToQueue = async (
  payload: RoomGenerationJob,
  correlationId: string | undefined, // the request that asked for it, to follow in the logs
) => {
  await roomGenerationQueue.add(ROOM_GENERATION_PAYLOAD, { payload, correlationId });
};
