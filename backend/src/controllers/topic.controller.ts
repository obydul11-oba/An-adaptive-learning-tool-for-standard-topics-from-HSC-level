import { Request, Response } from "express";
import { Errors } from "../core/errors.js";
import { TopicQuestionsQuery } from "../schemas/learning.schema.js";
import { topicService } from "../services/topic.service.js";

export const topicController = {
  async detail(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await topicService.getTopicDetail(req.params.id!, req.user.id);
    res.status(200).json(result);
  },

  async questions(req: Request, res: Response): Promise<void> {
    if (!req.user) throw Errors.unauthorized();
    const result = await topicService.getTopicQuestions(
      req.params.id!,
      req.user.id,
      req.query as unknown as TopicQuestionsQuery
    );
    res.status(200).json(result);
  },
};
