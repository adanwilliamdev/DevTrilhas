import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AddressInfo } from 'node:net';
import { loadConfig } from '../src/config';
import { createServices } from '../src/container';
import quizzes from '../src/data/quizzes.json';
import { startHttpServer } from '../src/http/server';
import { runCli } from '../src/index';
import { silentLogger } from '../src/logger';
import { buildTools } from '../src/mcp/tools';
import { emptyCertificateState, CertificateService } from '../src/services/certificateService';
import { MemoryStore } from '../src/storage/store';
import { makeServices } from './helpers';

const answersFor = (ids: string[], right: boolean) =>
  ids.map((id) => {
    const answer = quizzes.find((q) => q.id === id)!.answer;
    return { questionId: id, choice: right ? answer : answer === 'A' ? 'B' : 'A' };
  });

test('a resposta certa não é sistematicamente a alternativa mais longa', () => {
  const longest = quizzes.filter((q) => {
    const right = q.options[q.answer.charCodeAt(0) - 65];
    return q.options.every((o) => o === right || o.length < right.length);
  });
  expect(longest.length / quizzes.length).toBeLessThanOrEqual(0.35);
});

test('repetir questões logo após ver o gabarito não aprova o nível', () => {
  const s = makeServices();
  const ids = s.quizzes.listQuestions({ tech: 'java', level: 'iniciante' }).slice(0, 3).map((q) => q.id);
  const send = (right: boolean) => s.progress.recordQuizResult('Ana Lima', s.quizzes.evaluate(answersFor(ids, right)));
  const missing = () => s.progress.getCompletionStatus('Ana Lima', 'java', 'iniciante').missingQuizLevels;
  send(false);
  expect(send(true).eligibleForLevel).toBe(0);
  expect(missing()).toEqual(['iniciante']);
  s.clockState.now = new Date(s.clockState.now.getTime() + 25 * 3600 * 1000);
  expect(send(true).eligibleForLevel).toBe(3);
  expect(missing()).toEqual([]);
});

test('quizzes de uma trilha não aparecem no ranking de outra', () => {
  const s = makeServices();
  s.progress.completeModule('Ana Lima', s.trails.getLearningPath('node').steps[0].module.id);
  const ids = s.quizzes.listQuestions({ tech: 'java' }).slice(0, 3).map((q) => q.id);
  s.progress.recordQuizResult('Ana Lima', s.quizzes.evaluate(answersFor(ids, true)));
  expect(s.progress.leaderboard({ tech: 'node' }).entries[0].quizzesPassed).toBe(0);
  expect(s.progress.leaderboard({ tech: 'java' }).entries[0].quizzesPassed).toBe(1);
});

test('apagar os campos de revogação não reativa o certificado', () => {
  const store = new MemoryStore(emptyCertificateState());
  const certificates = new CertificateService({ store, secret: 'segredo-de-teste-123456' });
  const { id } = certificates.issueCertificate('Ana Lima', 'java').certificate;
  certificates.revokeCertificate(id);
  store.update((state) => {
    const c = state.certificates[id];
    c.valid = true;
    delete c.revokedAt;
    delete c.revocationSignature;
  });
  expect(certificates.verify(id).status).toBe('tampered');
});

test('modo compartilhado oculta as ferramentas administrativas', () => {
  const s = makeServices();
  const names = buildTools({ ...s, config: { ...s.config, sharedMode: true } }).map((t) => t.name);
  expect(names).not.toContain('delete_user_data');
  expect(names).toContain('get_progress');
});

test('quiz aberto sobrevive ao reinício e só pode ser enviado uma vez', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-'));
  const start = () => createServices(loadConfig({ GEO_DATA_DIR: dir }), silentLogger);
  const quiz = start().quizzes.generate({ tech: 'java', count: 3 });
  const answers = answersFor(quiz.questions.map((q) => q.id), true);
  expect(start().quizzes.submit(quiz.quizId, answers).correct).toBe(3);
  expect(() => start().quizzes.submit(quiz.quizId, answers)).toThrow('já respondido');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI: porta vazia é erro; revoke e delete-user funcionam', async () => {
  const s = makeServices();
  const io = {
    stdout: jest.fn(),
    stderr: jest.fn(),
    createServices: () => s,
    startServer: jest.fn(),
    startHttp: jest.fn(),
  };
  const { id } = s.certificates.issueCertificate('Ana Lima', 'java').certificate;
  expect(await runCli(['http', '--port='], io)).toBe(2);
  expect(await runCli(['revoke', id, 'teste'], io)).toBe(0);
  expect(s.certificates.verify(id).status).toBe('revoked');
  expect(await runCli(['delete-user', 'Ana Lima'], io)).toBe(2);
  expect(await runCli(['delete-user', 'Ana Lima', '--yes'], io)).toBe(0);
  expect(s.certificates.verify(id).status).toBe('not_found');
});

test('servidor HTTP aplica o limite de requisições e recusa escrita', async () => {
  const server = await startHttpServer(makeServices(), 0, '127.0.0.1', { rateLimit: 2 });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/health`;
  expect((await fetch(url)).status).toBe(200);
  expect((await fetch(url, { method: 'POST' })).status).toBe(405);
  expect((await fetch(url)).status).toBe(429);
  await new Promise((done) => server.close(done));
});
