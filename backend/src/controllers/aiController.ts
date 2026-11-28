import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { Conversation } from '../models/Conversation';
import { N8nService } from '../services/n8nService';

export class AiController {
  private static extractAnswer(webhookResponse: any) {
    const result = Array.isArray(webhookResponse) ? webhookResponse[0] : webhookResponse;
    return result?.answer || result?.text || result?.message || result?.data?.answer || '';
  }

  static async ask(req: AuthenticatedRequest, res: Response) {
    try {
      const { question } = req.body;

      if (!question) {
        return res.status(400).json({ message: 'Question prompt is required.' });
      }

      console.log(`[AI Controller] Query received: "${question}"`);
      const companyId = req.user?.companyId;
      const userId = req.user?.id;
      if (!companyId || !userId) {
        return res.status(401).json({ message: 'Unauthorized tenant session' });
      }

      const recentHistory = await Conversation.find({ companyId, userId })
        .sort({ createdAt: -1 })
        .limit(5)
        .select('userQuestion aiAnswer timestamp')
        .lean();

      const webhookResponse = await N8nService.triggerCopilot({
        companyId,
        question,
        user: {
          id: userId,
          name: req.user?.name,
          email: req.user?.email,
          role: req.user?.role,
          employeeId: req.user?.employeeId
        },
        recentHistory: recentHistory.reverse()
      });

      if (webhookResponse?.success === false) {
        return res.status(502).json({
          message: 'IntelliHR Copilot workflow failed',
          error: webhookResponse.error
        });
      }

      const answer = AiController.extractAnswer(webhookResponse);
      if (!answer) {
        return res.status(502).json({
          message: 'IntelliHR Copilot workflow returned no answer'
        });
      }

      await Conversation.create({ companyId, userId, userQuestion: question, aiAnswer: answer });

      res.json({ answer, source: 'n8n' });
    } catch (error: any) {
      res.status(500).json({ message: 'AI Agent failed to resolve question', error: error.message });
    }
  }
}
