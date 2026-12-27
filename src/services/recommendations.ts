import { Challenge, ChallengeService } from './challengeService';
import { UserRecord } from './progressTypes';
import type { ModuleBrief } from './progressService';

export interface Recommendation {
  tech: string;
  status: 'in_progress' | 'completed';
  nextModules: ModuleBrief[];
  suggestedChallenge?: Pick<Challenge, 'id' | 'title' | 'level' | 'estimatedTime'>;
  tip: string;
}

export function recommendFor(
  challenges: ChallengeService,
  user: UserRecord | undefined,
  key: string,
  nextModules: ModuleBrief[]
): Recommendation {
  if (nextModules.length === 0) {
    return {
      tech: key,
      status: 'completed',
      nextModules: [],
      tip: 'Trilha concluída! Emita seu certificado com issue_certificate.',
    };
  }

  const currentLevel = nextModules[0].level;
  const done = user
    ? challenges.listChallenges({ tech: key }).filter((c) => user.challenges[c.id]?.passed)
    : [];
  let suggestedChallenge: Recommendation['suggestedChallenge'];
  try {
    const pick = challenges.pickChallenge(key, currentLevel, { excludeIds: done.map((c) => c.id) });
    if (!pick.repeated) {
      const { id, title, level, estimatedTime } = pick.challenge;
      suggestedChallenge = { id, title, level, estimatedTime };
    }
  } catch {
    /* nível sem desafios: apenas não sugere */
  }
  return {
    tech: key,
    status: 'in_progress',
    nextModules,
    suggestedChallenge,
    tip: `Próximo passo: "${nextModules[0].name}" (~${nextModules[0].hours}h).`,
  };
}
