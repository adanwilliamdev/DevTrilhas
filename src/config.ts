import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ValidationError } from './errors';
import { LOG_LEVELS, LogLevel } from './logger';

/** Valor de DEVTRILHAS_DATA_DIR que desativa a persistência (tudo em memória). */
export const MEMORY_DIR = ':memory:';

export interface AppConfig {
  /** Diretório de dados; null = somente memória. */
  dataDir: string | null;
  /** Segredo HMAC dos certificados; null = gerado/lido do diretório de dados. */
  certSecret: string | null;
  /** Se true, certificados só são emitidos com conclusão comprovada pelo progresso. */
  strictCertificates: boolean;
  /** Pontuação mínima (1-100) para aprovar um desafio. */
  passScore: number;
  logLevel: LogLevel;
  /** Fuso IANA usado para formatar datas nos certificados. */
  timezone: string;
  /** Porta do servidor HTTP público (comando `http`). */
  httpPort: number;
  /** Interface do servidor HTTP; por padrão só localhost (exponha explicitamente, ex.: 0.0.0.0). */
  httpHost: string;
  /** true somente atrás de um proxy reverso confiável. */
  trustProxy: boolean;
  /** true quando várias pessoas usam o servidor: oculta as ferramentas administrativas do MCP. */
  sharedMode: boolean;
  /** Quando definido, o MCP só age em nome desta pessoa. */
  lockedUser: string | null;
}

type Env = Record<string, string | undefined>;

function parseBool(env: Env, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const v = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  throw new ValidationError(`Variável ${key} inválida: use true ou false`);
}

/** Aceita as variáveis `GEO_*` do nome anterior; as `DEVTRILHAS_*` têm prioridade. */
function withLegacyNames(env: Env): Env {
  const result: Env = { ...env };
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith('GEO_')) continue;
    const current = `DEVTRILHAS_${key.slice(4)}`;
    if (!result[current]?.trim()) result[current] = value;
  }
  return result;
}

/** ~/.devtrilhas; instalações anteriores continuam usando a pasta antiga, sem mover arquivos. */
function defaultDataDir(): string {
  const current = path.join(os.homedir(), '.devtrilhas');
  const legacy = path.join(os.homedir(), '.geo-explorer');
  return !fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current;
}

export function loadConfig(rawEnv: Env = process.env): AppConfig {
  const env = withLegacyNames(rawEnv);
  const rawDir = env.DEVTRILHAS_DATA_DIR?.trim();
  const dataDir =
    rawDir === MEMORY_DIR ? null : path.resolve(rawDir || defaultDataDir());

  const secret = env.DEVTRILHAS_CERT_SECRET?.trim() || null;
  if (secret !== null && secret.length < 16) {
    throw new ValidationError('DEVTRILHAS_CERT_SECRET deve ter pelo menos 16 caracteres');
  }

  const passRaw = env.DEVTRILHAS_PASS_SCORE?.trim();
  const passScore = passRaw ? Number(passRaw) : 70;
  if (!Number.isInteger(passScore) || passScore < 1 || passScore > 100) {
    throw new ValidationError('DEVTRILHAS_PASS_SCORE deve ser um inteiro entre 1 e 100');
  }

  const logLevel = (env.DEVTRILHAS_LOG_LEVEL?.trim().toLowerCase() || 'info') as LogLevel;
  if (!LOG_LEVELS.includes(logLevel)) {
    throw new ValidationError(`DEVTRILHAS_LOG_LEVEL inválido. Use: ${LOG_LEVELS.join(', ')}`);
  }

  const timezone = env.DEVTRILHAS_TIMEZONE?.trim() || 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: timezone });
  } catch {
    throw new ValidationError(`DEVTRILHAS_TIMEZONE inválido: ${timezone}`);
  }

  const portRaw = env.DEVTRILHAS_HTTP_PORT?.trim();
  const httpPort = portRaw ? Number(portRaw) : 8080;
  if (!Number.isInteger(httpPort) || httpPort < 0 || httpPort > 65535) {
    throw new ValidationError('DEVTRILHAS_HTTP_PORT deve ser um inteiro entre 0 e 65535');
  }
  const lockedUser = env.DEVTRILHAS_USER?.trim() || null;
  if (lockedUser !== null && !/[\p{L}\p{N}].*/u.test(lockedUser.length >= 3 ? lockedUser : '')) {
    throw new ValidationError('DEVTRILHAS_USER deve ter pelo menos 3 caracteres, com letras ou números');
  }
  const httpHost = env.DEVTRILHAS_HTTP_HOST?.trim() || '127.0.0.1';

  return {
    dataDir,
    certSecret: secret,
    strictCertificates: parseBool(env, 'DEVTRILHAS_STRICT_CERTIFICATES', false),
    passScore,
    logLevel,
    timezone,
    httpPort,
    httpHost,
    trustProxy: parseBool(env, 'DEVTRILHAS_TRUST_PROXY', false),
    lockedUser,
    sharedMode: parseBool(env, 'DEVTRILHAS_SHARED_MODE', false),
  };
}
