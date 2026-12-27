import { loadConfig } from '../src/config';
import {
  asArgs, didYouMean, levenshtein, normalizeKey, optionalInt, optionalString,
  parseCertificateLevel, parseLevel, requireBoolArray, requireString, slugify,
} from '../src/validation';

describe('validation', () => {
  test('normalizeKey e slugify', () => {
    expect(normalizeKey('  Intermediário  ')).toBe('intermediario');
    expect(slugify('João da Silva!')).toBe('joao-da-silva');
    expect(slugify('***')).toBe('');
  });

  test('levenshtein e didYouMean', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(didYouMean('pyton', ['python', 'java'])).toBe('python');
    expect(didYouMean('zzzzzz', ['python', 'java'])).toBe(undefined);
  });

  test('parseLevel aceita acentos e inglês; parseCertificateLevel aceita completo', () => {
    expect(parseLevel('Avançado')).toBe('avancado');
    expect(parseLevel('beginner')).toBe('iniciante');
    expect(() => parseLevel('mestre')).toThrow('Nível inválido');
    expect(parseCertificateLevel('Completo')).toBe('completo');
  });

  test('leitura de argumentos', () => {
    expect(asArgs(undefined)).toEqual({});
    expect(() => asArgs([1])).toThrow('objeto JSON');
    expect(requireString({ a: '  x ' }, 'a')).toBe('x');
    expect(() => requireString({}, 'a')).toThrow('obrigatório');
    expect(() => requireString({ a: 5 }, 'a')).toThrow('deve ser texto');
    expect(() => requireString({ a: 'a\nb' }, 'a')).toThrow('controle');
    expect(() => requireString({ a: 'x'.repeat(300) }, 'a')).toThrow('no máximo');
    expect(optionalString({ a: '   ' }, 'a')).toBe(undefined);
    expect(optionalInt({ n: 3 }, 'n', { min: 1, max: 5 })).toBe(3);
    expect(() => optionalInt({ n: 1.5 }, 'n')).toThrow('inteiro');
    expect(() => optionalInt({ n: 9 }, 'n', { max: 5 })).toThrow('entre');
    expect(requireBoolArray({ b: [true, false] }, 'b')).toEqual([true, false]);
    expect(() => requireBoolArray({ b: [1] }, 'b')).toThrow('lista de true/false');
  });
});

describe('loadConfig', () => {
  test('padrões', () => {
    const c = loadConfig({});
    expect(c.passScore).toBe(70);
    expect(c.strictCertificates).toBe(false);
    expect(c.logLevel).toBe('info');
    expect(c.dataDir).toMatch(/\.(devtrilhas|geo-explorer)$/);
  });

  test('valores customizados e modo memória', () => {
    const c = loadConfig({
      DEVTRILHAS_DATA_DIR: ':memory:', DEVTRILHAS_STRICT_CERTIFICATES: 'TRUE', DEVTRILHAS_PASS_SCORE: '80',
      DEVTRILHAS_LOG_LEVEL: 'debug', DEVTRILHAS_CERT_SECRET: 'x'.repeat(20),
    });
    expect(c.dataDir).toBe(null);
    expect(c.strictCertificates).toBe(true);
    expect(c.passScore).toBe(80);
    expect(c.logLevel).toBe('debug');
  });

  test('rejeita valores inválidos', () => {
    expect(() => loadConfig({ DEVTRILHAS_PASS_SCORE: '0' })).toThrow('DEVTRILHAS_PASS_SCORE');
    expect(() => loadConfig({ DEVTRILHAS_STRICT_CERTIFICATES: 'talvez' })).toThrow('DEVTRILHAS_STRICT_CERTIFICATES');
    expect(() => loadConfig({ DEVTRILHAS_LOG_LEVEL: 'tudo' })).toThrow('DEVTRILHAS_LOG_LEVEL');
    expect(() => loadConfig({ DEVTRILHAS_CERT_SECRET: 'curto' })).toThrow('16 caracteres');
    expect(() => loadConfig({ DEVTRILHAS_TIMEZONE: 'Marte/Olimpo' })).toThrow('DEVTRILHAS_TIMEZONE');
  });
});
