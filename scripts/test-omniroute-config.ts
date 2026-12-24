import assert from 'node:assert/strict';
import {
  getOpenAIApiKey,
  getOpenAIBaseUrl,
  getOpenAIDefaultModel,
  getOpenAIProvider
} from '../src/lib/agents/openAiClient';

const variableNames = [
  'OMNIROUTE_API_KEY',
  'OMNIRUTE_API_KEY',
  'OMNIROUTE_BASE_URL',
  'OMNIRUTE_BASE_URL',
  'OMNIROUTE_MODEL',
  'OMNIRUTE_MODEL',
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'OPENAI_MODEL'
];
const previousValues = new Map(variableNames.map(name => [name, process.env[name]]));

try {
  for (const name of variableNames) delete process.env[name];
  process.env.OPENAI_API_KEY = 'openai-test-key';
  process.env.OPENAI_BASE_URL = 'https://openai.example/v1';
  process.env.OPENAI_MODEL = 'openai-test-model';

  process.env.OMNIROUTE_API_KEY = 'omniroute-test-key';
  process.env.OMNIROUTE_BASE_URL = 'https://omniroute.example/v1/';
  process.env.OMNIROUTE_MODEL = 'omniroute-test-model';
  assert.equal(getOpenAIApiKey(), 'omniroute-test-key');
  assert.equal(getOpenAIBaseUrl(), 'https://omniroute.example/v1');
  assert.equal(getOpenAIDefaultModel(), 'omniroute-test-model');
  assert.equal(getOpenAIProvider(), 'omni_route');

  delete process.env.OMNIROUTE_API_KEY;
  delete process.env.OMNIROUTE_BASE_URL;
  delete process.env.OMNIROUTE_MODEL;
  process.env.OMNIRUTE_API_KEY = 'legacy-test-key';
  process.env.OMNIRUTE_BASE_URL = 'https://legacy.example/v1';
  process.env.OMNIRUTE_MODEL = 'legacy-test-model';
  assert.equal(getOpenAIApiKey(), 'legacy-test-key');
  assert.equal(getOpenAIBaseUrl(), 'https://legacy.example/v1');
  assert.equal(getOpenAIDefaultModel(), 'legacy-test-model');
  assert.equal(getOpenAIProvider(), 'omni_route');

  console.log('OmniRoute environment configuration tests passed.');

  // Kilo AI Gateway configuration & security tests
  const kiloVars = ['KILO_API_KEY', 'KILOCODE_API_KEY', 'KILO_BASE_URL', 'KILO_AI_GATEWAY_URL', 'KILO_MODEL'];
  const prevKilo = new Map(kiloVars.map(name => [name, process.env[name]]));
  try {
    for (const name of kiloVars) delete process.env[name];
    const {
      DEFAULT_KILO_BASE_URL,
      DEFAULT_KILO_MODEL,
      CURATED_KILO_MODELS,
      getKiloApiKey,
      getKiloBaseUrl,
      getKiloDefaultModel,
      isKiloConfigured,
      isValidKiloModelId
    } = await import('../src/lib/agents/kiloClient');
    const fs = await import('node:fs');
    const path = await import('node:path');

    assert.equal(isKiloConfigured(), false);
    assert.equal(getKiloBaseUrl(), DEFAULT_KILO_BASE_URL);
    assert.equal(getKiloDefaultModel(), DEFAULT_KILO_MODEL);
    assert.ok(CURATED_KILO_MODELS.some(m => m.id === 'kilo-auto/free' && m.isFree));

    process.env.KILO_API_KEY = 'kilo-test-key-secret';
    process.env.KILO_BASE_URL = 'https://api.kilo.ai/api/gateway/';
    process.env.KILO_MODEL = 'anthropic/claude-sonnet-4.5';
    assert.equal(isKiloConfigured(), true);
    assert.equal(getKiloApiKey(), 'kilo-test-key-secret');
    assert.equal(getKiloBaseUrl(), 'https://api.kilo.ai/api/gateway');
    assert.equal(getKiloDefaultModel(), 'anthropic/claude-sonnet-4.5');

    // SSRF & unsafe URL blocking
    process.env.KILO_BASE_URL = 'http://127.0.0.1:8080/v1';
    assert.equal(getKiloBaseUrl(), DEFAULT_KILO_BASE_URL);
    process.env.KILO_BASE_URL = 'https://169.254.169.254/latest';
    assert.equal(getKiloBaseUrl(), DEFAULT_KILO_BASE_URL);

    // Invalid model ID injection fallback
    process.env.KILO_MODEL = 'bad model with spaces';
    assert.equal(isValidKiloModelId('bad model with spaces'), false);
    assert.equal(getKiloDefaultModel(), DEFAULT_KILO_MODEL);

    const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    const settingsSource = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'settings', 'SecuritySettingsTab.tsx'), 'utf8');
    assert.match(serverSource, /\/api\/ai\/kilo\/models/);
    assert.match(serverSource, /\/api\/ai\/kilo\/chat/);
    assert.doesNotMatch(settingsSource, /placeholder=".*sk-|type="password".*kilo/i);

    console.log('Kilo AI Gateway configuration & security tests passed.');
  } finally {
    for (const [name, value] of prevKilo) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
} finally {
  for (const [name, value] of previousValues) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

