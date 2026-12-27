import { ChallengeService } from './challengeService';
import { rankFor, UserRecord } from './progressTypes';
import { QuizService } from './quizService';
import { TrailService } from './trailService';

export interface LeaderboardEntry {
  position: number;
  name: string;
  /** XP no escopo consultado (total ou da trilha). */
  xp: number;
  rankTitle: string;
  rankLevel: number;
  modulesCompleted: number;
  challengesPassed: number;
  quizzesPassed: number;
}

export interface Leaderboard {
  scope: string;
  total: number;
  entries: LeaderboardEntry[];
}

interface Catalog {
  trails: TrailService;
  challenges: ChallengeService;
  quizzes: QuizService;
}

/** Itens removidos do catálogo são ignorados. */
const safe = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined;
  }
};

/** XP do usuário na trilha (módulos + desafios + questões de quiz). */
function xpInTech(user: UserRecord, c: Catalog, tech: string): number {
  let total = 0;
  for (const id of Object.keys(user.modules)) {
    const mod = safe(() => c.trails.getModule(id));
    if (mod?.tech === tech) total += Math.round(mod.hours * 10);
  }
  for (const [id, record] of Object.entries(user.challenges)) {
    if (safe(() => c.challenges.getChallenge(id).tech) === tech) total += record.xpAwarded;
  }
  for (const [id, record] of Object.entries(user.quiz?.questions ?? {})) {
    if (safe(() => c.quizzes.getQuestion(id).tech) === tech) total += record.xpAwarded;
  }
  return total;
}

/** Em registros antigos não há contagem por trilha: usa os níveis aprovados como piso. */
function quizzesPassed(user: UserRecord, tech?: string): number {
  if (!tech) return user.quiz?.passed ?? 0;
  const levels = user.quiz?.passedLevels?.filter((key) => key.startsWith(`${tech}:`)).length ?? 0;
  return Math.max(user.quiz?.passedByTech?.[tech] ?? 0, levels);
}

export function buildLeaderboard(users: UserRecord[], c: Catalog, tech: string | undefined, limit: number): Leaderboard {
  const scored = users
    .map((user) => ({ user, xp: tech ? xpInTech(user, c, tech) : user.xp }))
    .filter((s) => s.xp > 0)
    .sort((a, b) => b.xp - a.xp || a.user.name.localeCompare(b.user.name));

  let previousXp = -1;
  let previousPosition = 0;
  const entries = scored.map(({ user, xp }, index): LeaderboardEntry => {
    const position = xp === previousXp ? previousPosition : index + 1;
    previousXp = xp;
    previousPosition = position;
    const rank = rankFor(user.xp);
    return {
      position,
      name: user.name,
      xp,
      rankTitle: rank.title,
      rankLevel: rank.level,
      modulesCompleted: Object.keys(user.modules).filter((id) => !tech || safe(() => c.trails.getModule(id).tech) === tech)
        .length,
      challengesPassed: Object.entries(user.challenges).filter(
        ([id, r]) => r.passed && (!tech || safe(() => c.challenges.getChallenge(id).tech) === tech)
      ).length,
      quizzesPassed: quizzesPassed(user, tech),
    };
  });

  return { scope: tech ?? 'global', total: entries.length, entries: entries.slice(0, limit) };
}
