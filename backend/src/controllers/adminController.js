import { userRepository } from '../repositories/userRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { chatRepository } from '../repositories/chatRepository.js';
import { isGeminiConfigured } from '../ai/geminiClient.js';
import { AppError } from '../utils/errors.js';

export function createAdminController({ getAllSimulators, getWsHub }) {
  return {
    async getOverview(_req, res) {
      const [users, userCount, matches, moderationEvents] = await Promise.all([
        userRepository.listAll(100),
        userRepository.countAll(),
        matchRepository.findAll(),
        chatRepository.getModerationEvents(null, 50),
      ]);

      const simulators = getAllSimulators ? getAllSimulators() : [];
      const wsStats = getWsHub?.()?.getStats() || {
        totalClients: 0,
        perMatch: {},
        totalBroadcasts: 0,
        redisEnabled: false,
      };

      return res.status(200).json({
        stats: {
          totalUsers: userCount,
          totalMatches: matches.length,
          connectedClients: wsStats.totalClients,
          totalBroadcasts: wsStats.totalBroadcasts,
          blockedEventsCount: moderationEvents.length,
          geminiConfigured: isGeminiConfigured(),
          redisEnabled: wsStats.redisEnabled,
        },
        users: users.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          createdAt: u.created_at,
        })),
        matches: matches.map((m) => ({
          id: m.id,
          homeTeam: m.home_team,
          awayTeam: m.away_team,
          status: m.status,
          totalRuns: m.total_runs,
          totalWickets: m.total_wickets,
          currentOver: m.current_over,
          currentInnings: m.current_innings,
          matchCycle: m.match_cycle,
        })),
        simulators,
        ws: wsStats,
        moderationEvents,
      });
    },

    async deleteChatMessage(req, res) {
      const { messageId } = req.params;
      const deleted = await chatRepository.deleteMessage(messageId);
      if (!deleted) {
        throw new AppError('Chat message not found.', 404, 'NOT_FOUND');
      }
      return res.status(200).json({ deletedId: deleted.id });
    },
  };
}
