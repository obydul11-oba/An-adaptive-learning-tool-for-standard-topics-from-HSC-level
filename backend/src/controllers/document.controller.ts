import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { documentService } from "../services/document.service.js";

export const documentController = {
  async upload(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    if (!req.file) {
      throw Errors.badRequest("FILE_REQUIRED", "অনুগ্রহ করে একটি PDF ফাইল নির্বাচন করুন।");
    }

    const result = await documentService.uploadDocument({
      userId: req.user.id,
      subjectCode: req.body.subjectCode,
      title: req.body.title,
      originalFilename: req.file.originalname || "chapter.pdf",
      buffer: req.file.buffer,
    });

    res.status(result.duplicate ? 200 : 202).json(result);
  },

  async list(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const limit = Number(req.query.limit ?? 20);
    const cursor = req.query.cursor as string | undefined;
    const result = await documentService.listMyDocuments(req.user.id, limit, cursor);
    res.status(200).json(result);
  },

  async getById(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const doc = await documentService.getDocumentDetail(req.params.id!, req.user.id);
    res.status(200).json(doc);
  },

  async getPages(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await documentService.getDocumentPages(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async getChapter(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await documentService.getDocumentChapterStructure(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async remove(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    await documentService.deleteDocument(req.params.id!, req.user.id);
    res.status(204).send();
  },

  async retry(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await documentService.retryDocument(req.params.id!, req.user.id);
    res.status(202).json(result);
  },
};
