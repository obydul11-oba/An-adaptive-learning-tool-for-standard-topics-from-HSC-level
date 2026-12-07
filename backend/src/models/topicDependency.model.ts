import mongoose, { Document, Schema, Types } from "mongoose";

export interface ITopicDependency extends Document {
  chapterId: Types.ObjectId;
  topicId: Types.ObjectId;
  requiresTopicId: Types.ObjectId;
  kind: "PREREQUISITE" | "RELATED";
  rationale: string;
  evidencePages: number[];
  createdAt: Date;
}

const topicDependencySchema = new Schema<ITopicDependency>(
  {
    chapterId: { type: Schema.Types.ObjectId, ref: "Chapter", required: true },
    topicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    requiresTopicId: { type: Schema.Types.ObjectId, ref: "Topic", required: true },
    kind: { type: String, enum: ["PREREQUISITE", "RELATED"], default: "PREREQUISITE", required: true },
    rationale: { type: String, required: true },
    evidencePages: { type: [Number], default: [] },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "topic_dependencies",
  }
);

topicDependencySchema.index({ topicId: 1, requiresTopicId: 1 }, { unique: true });
topicDependencySchema.index({ requiresTopicId: 1 });
topicDependencySchema.index({ chapterId: 1 });

export const TopicDependencyModel = mongoose.model<ITopicDependency>(
  "TopicDependency",
  topicDependencySchema
);
