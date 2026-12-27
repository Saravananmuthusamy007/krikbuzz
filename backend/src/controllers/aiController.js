import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { chatWithMatchAssistant } from '../ai/askMatchService.js';
import { AppError } from '../utils/errors.js';

export const aiController = {
  async chat(req, res) {
    const { message, matchId, conversationId } = req.body;
    let match = null;
    let cycleBalls = [];

    if (matchId) {
      match = await matchRepository.findById(matchId);
      if (!match) {
        throw new AppError(`Match "${matchId}" not found.`, 404, 'MATCH_NOT_FOUND');
      }
      cycleBalls = await ballRepository.findByCycle(matchId, Number(match.match_cycle || 1));
    }

    const result = await chatWithMatchAssistant({
      match,
      cycleBalls,
      message,
      conversationId,
    });

    return res.status(200).json({
      answer: result.answer,
      conversationId: result.conversationId,
      contextType: result.contextType,
      intent: result.intent,
      grounded: result.grounded,
      source: result.source,
      timestamp: new Date().toISOString(),
    });
  },
};
