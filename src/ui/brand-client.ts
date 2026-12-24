import { BRAND_ICONS } from './brand-icons'

const CLIENT_RULES: [string, string][] = [
  ['ClaudeCode', 'claude[-_ ]?code'],
  ['Codex', '\\bcodex\\b'],
  ['OpenCode', 'opencode'],
  ['OpenAI', 'openai|chatgpt|\\bgpt[-_ ]?[345]|\\bo[134]([-_]|$)'],
  ['Anthropic', 'anthropic'],
  ['Claude', 'claude'],
  ['DeepSeek', 'deepseek'],
  ['Moonshot', 'moonshot'],
  ['Kimi', 'kimi'],
  ['Zhipu', 'zhipu|bigmodel|\\bglm[-_ ]?[0-9]|chatglm'],
  ['ZAI', '\\bz\\.ai\\b|^zai$'],
  ['ChatGLM', 'glm'],
  ['OpenRouter', 'openrouter'],
  ['XAI', '\\bxai\\b|\\bx\\.ai\\b'],
  ['Grok', 'grok'],
  ['Groq', '\\bgroq\\b'],
  ['Mistral', 'mistral|mixtral'],
  ['Gemini', 'gemini'],
  ['Google', 'google|googleapis'],
  ['Bailian', 'bailian'],
  ['Qwen', 'qwen|tongyi'],
  ['Ollama', 'ollama'],
  ['Meta', 'llama|\\bmeta\\b'],
  ['SiliconCloud', 'silicon(flow|cloud)'],
  ['Volcengine', 'volcengine|\\bark\\b'],
  ['AlibabaCloud', 'aliyun|alibaba'],
  ['Doubao', 'doubao'],
  ['ByteDance', 'bytedance'],
  ['Stepfun', 'stepfun|step-[0-9]'],
  ['Minimax', 'minimax|abab'],
  ['Baichuan', 'baichuan'],
  ['Hunyuan', 'hunyuan'],
  ['Spark', '\\bspark\\b|xinghuo'],
  ['Cohere', 'cohere|command-r'],
  ['Perplexity', 'perplexity|sonar'],
  ['Fireworks', 'fireworks'],
  ['Together', 'together'],
  ['HuggingFace', 'huggingface|hf\\.co'],
  ['Cloudflare', 'cloudflare|workers-ai'],
  ['Bedrock', 'bedrock'],
  ['AzureAI', 'azure'],
  ['Nvidia', 'nvidia|nemotron'],
  ['MCP', '\\bmcp\\b'],
  ['Cursor', 'cursor'],
  ['Windsurf', 'windsurf'],
  ['Copilot', 'copilot'],
  ['ModelScope', 'modelscope'],
  ['BaiduCloud', 'baidu|qianfan'],
  ['TencentCloud', 'tencent|qcloud'],
  ['XiaomiMiMo', 'xiaomi|mimo'],
  ['LongCat', 'longcat'],
  ['NousResearch', 'nous'],
  ['Nebius', 'nebius'],
  ['Vercel', 'vercel'],
  ['AiHubMix', 'aihubmix'],
  ['Ai302', '302ai|302\\.ai'],
  ['CherryStudio', 'cherry'],
  ['Cline', 'cline'],
  ['KiloCode', 'kilo'],
]

// Plain browser JS prelude: attaches window.brandIconHtml / window.brandTileHtml helpers.
export const BRAND_CLIENT_JS = `(() => {
  var ICONS = ${JSON.stringify(BRAND_ICONS)};
  var RULES = ${JSON.stringify(CLIENT_RULES)}.map(function (r) { return [r[0], new RegExp(r[1], 'i')]; });
  function matchKey(text) {
    var s = String(text || '').toLowerCase();
    if (!s) return null;
    for (var i = 0; i < RULES.length; i++) {
      if (ICONS[RULES[i][0]] && RULES[i][1].test(s)) return RULES[i][0];
    }
    return null;
  }
  window.petrelBrandKey = matchKey;
  window.brandIconHtml = function (keyOrId, size) {
    var k = ICONS[keyOrId] ? keyOrId : matchKey(keyOrId);
    if (!k) return '';
    var px = Number(size) || 18;
    return '<span class="lobe-icon" style="width:' + px + 'px;height:' + px + 'px">' + ICONS[k].svg + '</span>';
  };
  window.brandTileHtml = function (nameOrId, size) {
    var k = matchKey(nameOrId);
    if (!k) return null;
    var s = Number(size) || 32;
    var inner = Math.round(s * 0.62);
    return '<span class="brand-tile" style="width:' + s + 'px;height:' + s + 'px">' + window.brandIconHtml(k, inner) + '</span>';
  };
})();`
