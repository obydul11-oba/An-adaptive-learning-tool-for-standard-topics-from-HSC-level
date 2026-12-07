import { z } from "zod";

const objectIdRegex = /^[a-f\d]{24}$/i;

export const objectIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, "অবৈধ আইডি।"),
});

export const uploadDocumentBodySchema = z.object({
  subjectCode: z.string().trim().min(1, "বিষয় নির্বাচন করুন।").toLowerCase(),
  title: z.string().trim().min(1).max(200).optional(),
});

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().regex(objectIdRegex).optional(),
});

export type UploadDocumentBody = z.infer<typeof uploadDocumentBodySchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
