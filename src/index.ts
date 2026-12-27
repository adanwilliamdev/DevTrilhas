#!/usr/bin/env node
import { loadConfig } from './config';
import { createServices, Services } from './container';
import { AppError } from './errors';
import { createLogger } from './logger';
import { SERVER_NAME, VERSION } from './version';

const HELP = `${SERVER_NAME} v${VERSION} - servidor MCP de trilhas de aprendizagem

Uso:
  devtrilhas                 Inicia o servidor MCP via stdio (padrão)
  devtrilhas http [--port N] [--host H]
                               Servidor HTTP somente leitura: página pública de verificação de certificados e API do catálogo
  devtrilhas verify <código> Verifica um certificado (saída JSON; código de saída 1 se inválido)
  devtrilhas revoke <código> [motivo]
                               Revoga um certificado (administração)
  devtrilhas delete-user <nome> --yes
                               Apaga progresso e certificados de uma pessoa (administração)
  devtrilhas upgrade-certificates
                               Protege certificados v2 contra remoção da revogação
  devtrilhas --version       Mostra a versão
  devtrilhas --help          Mostra esta ajuda

Variáveis de ambiente:
  DEVTRILHAS_DATA_DIR                 Pasta de dados (padrão: ~/.devtrilhas; use ":memory:" para não persistir)
  DEVTRILHAS_CERT_SECRET              Segredo HMAC dos certificados (padrão: gerado em <DEVTRILHAS_DATA_DIR>/secret.key)
  DEVTRILHAS_STRICT_CERTIFICATES      true = só emite certificados com conclusão comprovada (padrão: false)
  DEVTRILHAS_PASS_SCORE               Nota mínima (1-100) para aprovar desafios (padrão: 70)
  DEVTRILHAS_LOG_LEVEL                debug | info | warn | error | silent (padrão: info; logs vão para stderr)
  DEVTRILHAS_SHARED_MODE              true = oculta do MCP revogação, exclusão, listagem e ranking (padrão: false)
  DEVTRILHAS_USER                     Nome da pessoa: o MCP só age em nome dela (padrão: sem restrição)
  DEVTRILHAS_TIMEZONE                 Fuso IANA das datas nos certificados (padrão: America/Sao_Paulo)
  DEVTRILHAS_HTTP_PORT                Porta do comando http (padrão: 8080)
  DEVTRILHAS_HTTP_HOST                Interface do comando http (padrão: 127.0.0.1; use 0.0.0.0 em contêiner)
  DEVTRILHAS_TRUST_PROXY              true = lê o IP do X-Forwarded-For (somente atrás de proxy confiável)
`;

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  createServices: () => Services;
  startServer: (services: Services) => Promise<unknown>;
  startHttp: (services: Services, port: number, host: string) => Promise<unknown>;
}

const defaultIo: CliIo = {
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  createServices: () => {
    const config = loadConfig();
    return createServices(config, createLogger(config.logLevel));
  },
  // Carregado sob demanda: `--help`, `--version` e `verify` não precisam do SDK MCP.
  startServer: async (services) => {
    const { runStdioServer } = await import('./mcp/server');
    return runStdioServer(services);
  },
  startHttp: async (services, port, host) => {
    const { startHttpServer } = await import('./http/server');
    return startHttpServer(services, port, host);
  },
};

/** Lê `--flag valor` e `--flag=valor`; retorna undefined se ausente. */
function flagValue(args: string[], flag: string): string | undefined | null {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag) return args[i + 1] ?? null;
    if (args[i].startsWith(`${flag}=`)) return args[i].slice(flag.length + 1);
  }
  return undefined;
}

/** Interpreta os argumentos e retorna o código de saída (null = servidor em execução). */
export async function runCli(argv: string[], io: CliIo = defaultIo): Promise<number | null> {
  const [command, ...rest] = argv;

  if (command === '--help' || command === '-h') {
    io.stdout(HELP);
    return 0;
  }
  if (command === '--version' || command === '-v') {
    io.stdout(`${VERSION}\n`);
    return 0;
  }
  if (command === 'verify') {
    const code = rest[0];
    if (!code) {
      io.stderr('Uso: devtrilhas verify <código do certificado>\n');
      return 2;
    }
    const result = io.createServices().certificates.verify(code);
    io.stdout(`${JSON.stringify(result, null, 2)}\n`);
    return result.valid ? 0 : 1;
  }
  if (command === 'revoke') {
    const [code, ...reason] = rest;
    if (!code) {
      io.stderr('Uso: devtrilhas revoke <código do certificado> [motivo]\n');
      return 2;
    }
    const result = io.createServices().certificates.revokeCertificate(code, reason.join(' ') || undefined);
    io.stdout(`${result.message}\n`);
    return 0;
  }
  if (command === 'delete-user') {
    const name = rest.filter((arg) => arg !== '--yes').join(' ');
    if (!name || !rest.includes('--yes')) {
      io.stderr('Uso: devtrilhas delete-user <nome> --yes\n');
      return 2;
    }
    const s = io.createServices();
    const progressDeleted = s.progress.deleteUser(name);
    const certificatesDeleted = s.certificates.deleteByUser(name);
    io.stdout(`${JSON.stringify({ progressDeleted, certificatesDeleted })}\n`);
    return 0;
  }
  if (command === 'upgrade-certificates') {
    io.stdout(`${JSON.stringify(io.createServices().certificates.upgradeCertificates())}\n`);
    return 0;
  }
  if (command === 'http') {
    const services = io.createServices();
    const portArg = flagValue(rest, '--port');
    const hostArg = flagValue(rest, '--host');
    const port = portArg === undefined ? services.config.httpPort : Number(portArg);
    if (portArg === null || hostArg === null || portArg?.trim() === '' || hostArg?.trim() === '' || !Number.isInteger(port) || port < 0 || port > 65535) {
      io.stderr('Uso: devtrilhas http [--port 0-65535] [--host endereço]\n');
      return 2;
    }
    await io.startHttp(services, port, hostArg ?? services.config.httpHost);
    return null;
  }
  if (command !== undefined && command !== 'serve') {
    io.stderr(`Comando desconhecido: ${command}\n\n${HELP}`);
    return 2;
  }

  await io.startServer(io.createServices());
  return null;
}

/** Mantido por compatibilidade com a API anterior. */
export async function startMCPServer(): Promise<void> {
  await runCli(['serve']);
}

if (require.main === module) {
  runCli(process.argv.slice(2))
    .then((code) => {
      if (code !== null) process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof AppError ? error.message : error instanceof Error ? (error.stack ?? error.message) : String(error);
      process.stderr.write(`Erro fatal: ${message}\n`);
      process.exit(1);
    });
  process.on('unhandledRejection', (reason: unknown) => {
    process.stderr.write(`Promise rejeitada sem tratamento: ${String(reason)}\n`);
  });
}
