// Generated from magpie internal/provider/presets.go via scripts/build-provider-presets.mjs
import type { ModelInfo, ProviderRow } from './types'

export interface PresetRegion {
  id: string
  name: string
  kind: ProviderRow['kind']
  baseUrl: string
  npm: string
  models: ModelInfo[]
  keysUrl?: string
  anthropicUrl?: string
  endpoints: Record<string, string>
}

export interface ProviderPreset {
  id: string
  name: string
  fullName?: string
  kind: ProviderRow['kind']
  baseUrl: string
  npm: string
  keysUrl?: string
  models: ModelInfo[]
  category?: 'vendor' | 'relay' | 'local' | string
  website?: string
  note?: string
  keyHint?: string
  noKey?: boolean
  noList?: boolean
  only?: string
  endpointHint?: string
  anthropicUrl?: string
  endpoints?: Record<string, string>
  regions?: PresetRegion[]
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    "id": "anthropic",
    "name": "Anthropic",
    "fullName": "Anthropic",
    "kind": "anthropic",
    "baseUrl": "https://api.anthropic.com/v1",
    "npm": "@ai-sdk/anthropic",
    "keysUrl": "https://console.anthropic.com/settings/keys",
    "models": [
      {
        "id": "claude-opus-4-5",
        "name": "Claude Opus 4.5",
        "limit": {
          "context": 200000,
          "output": 64000
        },
        "reasoning": true,
        "cost": {
          "input": 5,
          "output": 25,
          "cache_read": 0.5,
          "cache_write": 6.25
        }
      },
      {
        "id": "claude-sonnet-4-5",
        "name": "Claude Sonnet 4.5",
        "limit": {
          "context": 200000,
          "output": 64000
        },
        "reasoning": true,
        "cost": {
          "input": 3,
          "output": 15,
          "cache_read": 0.3,
          "cache_write": 3.75
        }
      },
      {
        "id": "claude-haiku-4-5",
        "name": "Claude Haiku 4.5",
        "limit": {
          "context": 200000,
          "output": 64000
        },
        "cost": {
          "input": 1,
          "output": 5,
          "cache_read": 0.1
        }
      }
    ],
    "category": "vendor",
    "website": "https://console.anthropic.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.anthropic.com/v1",
    "endpoints": {
      "anthropic": "https://api.anthropic.com/v1"
    }
  },
  {
    "id": "openai",
    "name": "OpenAI",
    "fullName": "OpenAI",
    "kind": "chat",
    "baseUrl": "https://api.openai.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.openai.com/api-keys",
    "models": [
      {
        "id": "gpt-5.2",
        "name": "GPT-5.2",
        "limit": {
          "context": 400000,
          "output": 128000
        },
        "reasoning": true,
        "cost": {
          "input": 1.75,
          "output": 14,
          "cache_read": 0.175
        }
      },
      {
        "id": "gpt-5-mini",
        "name": "GPT-5 mini",
        "limit": {
          "context": 400000,
          "output": 128000
        },
        "reasoning": true,
        "cost": {
          "input": 0.25,
          "output": 2,
          "cache_read": 0.025
        }
      },
      {
        "id": "gpt-4.1",
        "name": "GPT-4.1",
        "limit": {
          "context": 1047576,
          "output": 32768
        },
        "cost": {
          "input": 2,
          "output": 8,
          "cache_read": 0.5
        }
      }
    ],
    "category": "vendor",
    "website": "https://platform.openai.com",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.openai.com/v1",
      "responses": "https://api.openai.com/v1"
    }
  },
  {
    "id": "google",
    "name": "Google Gemini",
    "fullName": "Google Gemini",
    "kind": "chat",
    "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://aistudio.google.com/apikey",
    "models": [],
    "category": "vendor",
    "website": "https://aistudio.google.com",
    "note": "Gemini Developer API",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://generativelanguage.googleapis.com/v1beta/openai"
    }
  },
  {
    "id": "deepseek",
    "name": "DeepSeek",
    "fullName": "DeepSeek",
    "kind": "chat",
    "baseUrl": "https://api.deepseek.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.deepseek.com/api_keys",
    "models": [
      {
        "id": "deepseek-chat",
        "name": "DeepSeek Chat",
        "limit": {
          "context": 128000,
          "output": 8192
        },
        "cost": {
          "input": 0.28,
          "output": 0.42,
          "cache_read": 0.028
        }
      },
      {
        "id": "deepseek-reasoner",
        "name": "DeepSeek Reasoner",
        "limit": {
          "context": 128000,
          "output": 8192
        },
        "reasoning": true,
        "cost": {
          "input": 0.28,
          "output": 0.42,
          "cache_read": 0.028
        }
      }
    ],
    "category": "vendor",
    "website": "https://platform.deepseek.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.deepseek.com/anthropic/v1",
    "endpoints": {
      "chat": "https://api.deepseek.com/v1",
      "responses": "https://api.deepseek.com/v1",
      "anthropic": "https://api.deepseek.com/anthropic/v1"
    }
  },
  {
    "id": "xai",
    "name": "xAI",
    "fullName": "xAI",
    "kind": "chat",
    "baseUrl": "https://api.x.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.x.ai",
    "models": [
      {
        "id": "grok-4",
        "name": "Grok 4",
        "limit": {
          "context": 256000,
          "output": 32768
        }
      }
    ],
    "category": "vendor",
    "website": "https://console.x.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.x.ai/v1",
    "endpoints": {
      "chat": "https://api.x.ai/v1",
      "responses": "https://api.x.ai/v1",
      "anthropic": "https://api.x.ai/v1"
    }
  },
  {
    "id": "meta",
    "name": "Meta",
    "fullName": "Meta Model API",
    "kind": "chat",
    "baseUrl": "https://api.meta.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://dev.meta.ai",
    "models": [],
    "category": "vendor",
    "website": "https://dev.meta.ai/docs",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.meta.ai/v1",
      "responses": "https://api.meta.ai/v1"
    }
  },
  {
    "id": "moonshot",
    "name": "Kimi",
    "fullName": "Kimi",
    "kind": "chat",
    "baseUrl": "https://api.moonshot.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.kimi.ai/console/api-keys?aff=magpie",
    "models": [
      {
        "id": "kimi-k2.5",
        "name": "Kimi K2.5",
        "limit": {
          "context": 256000,
          "output": 32768
        },
        "tool_call": true
      },
      {
        "id": "kimi-k2-thinking",
        "name": "Kimi K2 Thinking",
        "limit": {
          "context": 256000,
          "output": 32768
        },
        "reasoning": true
      }
    ],
    "category": "vendor",
    "website": "https://platform.kimi.ai?aff=magpie",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.moonshot.ai/anthropic/v1",
    "endpoints": {
      "chat": "https://api.moonshot.ai/v1",
      "anthropic": "https://api.moonshot.ai/anthropic/v1"
    }
  },
  {
    "id": "moonshot-cn",
    "name": "Kimi (China)",
    "fullName": "Kimi (China)",
    "kind": "chat",
    "baseUrl": "https://api.moonshot.cn/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.kimi.com/console/api-keys?aff=magpie",
    "models": [],
    "category": "vendor",
    "website": "https://platform.kimi.com?aff=magpie",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.moonshot.cn/anthropic/v1",
    "endpoints": {
      "chat": "https://api.moonshot.cn/v1",
      "anthropic": "https://api.moonshot.cn/anthropic/v1"
    }
  },
  {
    "id": "kimi-code",
    "name": "Kimi Code",
    "fullName": "Kimi Code",
    "kind": "chat",
    "baseUrl": "https://api.kimi.ai/coding/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://www.kimi.ai/code/console?aff=magpie",
    "models": [],
    "category": "vendor",
    "website": "https://www.kimi.ai/code?aff=magpie",
    "note": "Membership",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.kimi.ai/coding/v1",
    "endpoints": {
      "chat": "https://api.kimi.ai/coding/v1",
      "anthropic": "https://api.kimi.ai/coding/v1"
    }
  },
  {
    "id": "kimi-code-cn",
    "name": "Kimi Code (China)",
    "fullName": "Kimi Code (China)",
    "kind": "chat",
    "baseUrl": "https://api.kimi.com/coding/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://www.kimi.com/code/console?aff=magpie",
    "models": [],
    "category": "vendor",
    "website": "https://www.kimi.com/code?aff=magpie",
    "note": "Membership",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.kimi.com/coding/v1",
    "endpoints": {
      "chat": "https://api.kimi.com/coding/v1",
      "anthropic": "https://api.kimi.com/coding/v1"
    }
  },
  {
    "id": "zhipu",
    "name": "Zhipu GLM",
    "fullName": "Zhipu GLM",
    "kind": "chat",
    "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys",
    "models": [],
    "category": "vendor",
    "website": "https://open.bigmodel.cn",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://open.bigmodel.cn/api/anthropic/v1",
    "endpoints": {
      "chat": "https://open.bigmodel.cn/api/paas/v4",
      "anthropic": "https://open.bigmodel.cn/api/anthropic/v1"
    },
    "regions": [
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://open.bigmodel.cn/api/paas/v4",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys",
        "anthropicUrl": "https://open.bigmodel.cn/api/anthropic/v1",
        "endpoints": {
          "chat": "https://open.bigmodel.cn/api/paas/v4",
          "anthropic": "https://open.bigmodel.cn/api/anthropic/v1"
        }
      },
      {
        "id": "coding",
        "name": "Coding Plan",
        "kind": "chat",
        "baseUrl": "https://open.bigmodel.cn/api/coding/paas/v4",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys",
        "anthropicUrl": "https://open.bigmodel.cn/api/anthropic/v1",
        "endpoints": {
          "chat": "https://open.bigmodel.cn/api/coding/paas/v4",
          "responses": "https://open.bigmodel.cn/api/v1",
          "anthropic": "https://open.bigmodel.cn/api/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "zai",
    "name": "Z.ai",
    "fullName": "Z.ai",
    "kind": "chat",
    "baseUrl": "https://api.z.ai/api/paas/v4",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://z.ai/manage-apikey/apikey-list",
    "models": [
      {
        "id": "glm-4.7",
        "name": "GLM-4.7",
        "limit": {
          "context": 200000,
          "output": 128000
        }
      },
      {
        "id": "glm-4.6",
        "name": "GLM-4.6",
        "limit": {
          "context": 200000,
          "output": 128000
        }
      }
    ],
    "category": "vendor",
    "website": "https://z.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.z.ai/api/anthropic/v1",
    "endpoints": {
      "chat": "https://api.z.ai/api/paas/v4",
      "anthropic": "https://api.z.ai/api/anthropic/v1"
    },
    "regions": [
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://api.z.ai/api/paas/v4",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://z.ai/manage-apikey/apikey-list",
        "anthropicUrl": "https://api.z.ai/api/anthropic/v1",
        "endpoints": {
          "chat": "https://api.z.ai/api/paas/v4",
          "anthropic": "https://api.z.ai/api/anthropic/v1"
        }
      },
      {
        "id": "coding",
        "name": "Coding Plan",
        "kind": "chat",
        "baseUrl": "https://api.z.ai/api/coding/paas/v4",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://z.ai/manage-apikey/apikey-list",
        "anthropicUrl": "https://api.z.ai/api/anthropic/v1",
        "endpoints": {
          "chat": "https://api.z.ai/api/coding/paas/v4",
          "responses": "https://api.z.ai/api/v1",
          "anthropic": "https://api.z.ai/api/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "minimax",
    "name": "MiniMax",
    "fullName": "MiniMax",
    "kind": "chat",
    "baseUrl": "https://api.minimax.io/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.minimax.io/user-center/basic-information/interface-key",
    "models": [],
    "category": "vendor",
    "website": "https://platform.minimax.io",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.minimax.io/anthropic/v1",
    "endpoints": {
      "chat": "https://api.minimax.io/v1",
      "anthropic": "https://api.minimax.io/anthropic/v1"
    }
  },
  {
    "id": "minimax-cn",
    "name": "MiniMax (China)",
    "fullName": "MiniMax (China)",
    "kind": "chat",
    "baseUrl": "https://api.minimaxi.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.minimaxi.com/user-center/basic-information/interface-key",
    "models": [],
    "category": "vendor",
    "website": "https://platform.minimaxi.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.minimaxi.com/anthropic/v1",
    "endpoints": {
      "chat": "https://api.minimaxi.com/v1",
      "anthropic": "https://api.minimaxi.com/anthropic/v1"
    }
  },
  {
    "id": "stepfun",
    "name": "StepFun",
    "fullName": "StepFun",
    "kind": "chat",
    "baseUrl": "https://api.stepfun.ai/step_plan/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.stepfun.ai/interface-key",
    "models": [],
    "category": "vendor",
    "website": "https://platform.stepfun.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.stepfun.ai/step_plan/v1",
    "endpoints": {
      "chat": "https://api.stepfun.ai/step_plan/v1",
      "anthropic": "https://api.stepfun.ai/step_plan/v1"
    },
    "regions": [
      {
        "id": "plan",
        "name": "Step Plan",
        "kind": "chat",
        "baseUrl": "https://api.stepfun.ai/step_plan/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.stepfun.ai/interface-key",
        "anthropicUrl": "https://api.stepfun.ai/step_plan/v1",
        "endpoints": {
          "chat": "https://api.stepfun.ai/step_plan/v1",
          "anthropic": "https://api.stepfun.ai/step_plan/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://api.stepfun.ai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.stepfun.ai/interface-key",
        "anthropicUrl": "https://api.stepfun.ai/v1",
        "endpoints": {
          "chat": "https://api.stepfun.ai/v1",
          "anthropic": "https://api.stepfun.ai/v1"
        }
      }
    ]
  },
  {
    "id": "stepfun-cn",
    "name": "StepFun (China)",
    "fullName": "StepFun (China)",
    "kind": "chat",
    "baseUrl": "https://api.stepfun.com/step_plan/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.stepfun.com/interface-key",
    "models": [],
    "category": "vendor",
    "website": "https://platform.stepfun.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.stepfun.com/step_plan/v1",
    "endpoints": {
      "chat": "https://api.stepfun.com/step_plan/v1",
      "anthropic": "https://api.stepfun.com/step_plan/v1"
    },
    "regions": [
      {
        "id": "plan",
        "name": "Step Plan",
        "kind": "chat",
        "baseUrl": "https://api.stepfun.com/step_plan/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.stepfun.com/interface-key",
        "anthropicUrl": "https://api.stepfun.com/step_plan/v1",
        "endpoints": {
          "chat": "https://api.stepfun.com/step_plan/v1",
          "anthropic": "https://api.stepfun.com/step_plan/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://api.stepfun.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.stepfun.com/interface-key",
        "anthropicUrl": "https://api.stepfun.com/v1",
        "endpoints": {
          "chat": "https://api.stepfun.com/v1",
          "anthropic": "https://api.stepfun.com/v1"
        }
      }
    ]
  },
  {
    "id": "xiaomi",
    "name": "Xiaomi MiMo",
    "fullName": "Xiaomi MiMo",
    "kind": "chat",
    "baseUrl": "https://token-plan-cn.xiaomimimo.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.xiaomimimo.com/token-plan",
    "models": [],
    "category": "vendor",
    "website": "https://platform.xiaomimimo.com",
    "note": "Token Plan · pay as you go",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://token-plan-cn.xiaomimimo.com/anthropic/v1",
    "endpoints": {
      "chat": "https://token-plan-cn.xiaomimimo.com/v1",
      "responses": "https://token-plan-cn.xiaomimimo.com/v1",
      "anthropic": "https://token-plan-cn.xiaomimimo.com/anthropic/v1"
    },
    "regions": [
      {
        "id": "plan-cn",
        "name": "Plan · China",
        "kind": "chat",
        "baseUrl": "https://token-plan-cn.xiaomimimo.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.xiaomimimo.com/token-plan",
        "anthropicUrl": "https://token-plan-cn.xiaomimimo.com/anthropic/v1",
        "endpoints": {
          "chat": "https://token-plan-cn.xiaomimimo.com/v1",
          "responses": "https://token-plan-cn.xiaomimimo.com/v1",
          "anthropic": "https://token-plan-cn.xiaomimimo.com/anthropic/v1"
        }
      },
      {
        "id": "plan-sgp",
        "name": "Plan · Singapore",
        "kind": "chat",
        "baseUrl": "https://token-plan-sgp.xiaomimimo.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.xiaomimimo.com/token-plan",
        "anthropicUrl": "https://token-plan-sgp.xiaomimimo.com/anthropic/v1",
        "endpoints": {
          "chat": "https://token-plan-sgp.xiaomimimo.com/v1",
          "responses": "https://token-plan-sgp.xiaomimimo.com/v1",
          "anthropic": "https://token-plan-sgp.xiaomimimo.com/anthropic/v1"
        }
      },
      {
        "id": "plan-ams",
        "name": "Plan · Europe",
        "kind": "chat",
        "baseUrl": "https://token-plan-ams.xiaomimimo.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.xiaomimimo.com/token-plan",
        "anthropicUrl": "https://token-plan-ams.xiaomimimo.com/anthropic/v1",
        "endpoints": {
          "chat": "https://token-plan-ams.xiaomimimo.com/v1",
          "responses": "https://token-plan-ams.xiaomimimo.com/v1",
          "anthropic": "https://token-plan-ams.xiaomimimo.com/anthropic/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://api.xiaomimimo.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://platform.xiaomimimo.com/token-plan",
        "anthropicUrl": "https://api.xiaomimimo.com/anthropic/v1",
        "endpoints": {
          "chat": "https://api.xiaomimimo.com/v1",
          "responses": "https://api.xiaomimimo.com/v1",
          "anthropic": "https://api.xiaomimimo.com/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "longcat",
    "name": "LongCat",
    "fullName": "LongCat",
    "kind": "chat",
    "baseUrl": "https://api.longcat.chat/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://longcat.chat/platform/api_keys",
    "models": [],
    "category": "vendor",
    "website": "https://longcat.chat/platform/docs/zh/api-docs",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.longcat.chat/anthropic/v1",
    "endpoints": {
      "chat": "https://api.longcat.chat/openai/v1",
      "responses": "https://api.longcat.chat/openai/v1",
      "anthropic": "https://api.longcat.chat/anthropic/v1"
    }
  },
  {
    "id": "teleai",
    "name": "TeleAI",
    "fullName": "TeleAI",
    "kind": "chat",
    "baseUrl": "https://api-maas.teleai.com.cn/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.teleai.com.cn/model-service-web/system-management/api-key",
    "models": [
      {
        "id": "Xing4.0-29B-A4B",
        "name": "Xing4.0-29B-A4B"
      },
      {
        "id": "TeleChat3-438B-A24B",
        "name": "TeleChat3-438B-A24B"
      },
      {
        "id": "Xing4.1-Preview",
        "name": "Xing4.1-Preview"
      }
    ],
    "category": "vendor",
    "website": "https://www.teleai.com.cn/docOverview",
    "note": "星辰MaaS · 中国电信",
    "noKey": false,
    "noList": true,
    "anthropicUrl": "https://api-maas.teleai.com.cn/v1",
    "endpoints": {
      "chat": "https://api-maas.teleai.com.cn/v1",
      "responses": "https://api-maas.teleai.com.cn/v1",
      "anthropic": "https://api-maas.teleai.com.cn/v1"
    }
  },
  {
    "id": "baidu-qianfan",
    "name": "Baidu Qianfan",
    "fullName": "Baidu Qianfan",
    "kind": "chat",
    "baseUrl": "https://qianfan.baidubce.com/v2/tokenplan/personal",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.bce.baidu.com/qianfan/resource/token-plan",
    "models": [
      {
        "id": "qianfan-code-latest",
        "name": "qianfan-code-latest"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4-pro",
        "name": "deepseek-v4-pro"
      },
      {
        "id": "deepseek-v4-pro-0813",
        "name": "deepseek-v4-pro-0813"
      },
      {
        "id": "deepseek-v4-flash",
        "name": "deepseek-v4-flash"
      },
      {
        "id": "deepseek-v4-flash-0731",
        "name": "deepseek-v4-flash-0731"
      },
      {
        "id": "deepseek-v3.2",
        "name": "deepseek-v3.2"
      },
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.3-flash",
        "name": "glm-5.3-flash"
      },
      {
        "id": "glm-5.2",
        "name": "glm-5.2"
      },
      {
        "id": "glm-5.1",
        "name": "glm-5.1"
      },
      {
        "id": "glm-5",
        "name": "glm-5"
      }
    ],
    "category": "vendor",
    "website": "https://cloud.baidu.com/doc/qianfan/s/Dmrabu8b6",
    "note": "Token Plan · pay as you go",
    "noKey": false,
    "noList": true,
    "anthropicUrl": "https://qianfan.baidubce.com/anthropic/tokenplan/personal/v1",
    "endpoints": {
      "chat": "https://qianfan.baidubce.com/v2/tokenplan/personal",
      "responses": "https://qianfan.baidubce.com/v2/tokenplan/personal",
      "anthropic": "https://qianfan.baidubce.com/anthropic/tokenplan/personal/v1"
    },
    "regions": [
      {
        "id": "personal",
        "name": "Token Plan Personal",
        "kind": "chat",
        "baseUrl": "https://qianfan.baidubce.com/v2/tokenplan/personal",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.bce.baidu.com/qianfan/resource/token-plan",
        "anthropicUrl": "https://qianfan.baidubce.com/anthropic/tokenplan/personal/v1",
        "endpoints": {
          "chat": "https://qianfan.baidubce.com/v2/tokenplan/personal",
          "responses": "https://qianfan.baidubce.com/v2/tokenplan/personal",
          "anthropic": "https://qianfan.baidubce.com/anthropic/tokenplan/personal/v1"
        }
      },
      {
        "id": "team",
        "name": "Token Plan Enterprise",
        "kind": "chat",
        "baseUrl": "https://qianfan.baidubce.com/v2/tokenplan/team",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.bce.baidu.com/qianfan/resource/token-plan",
        "anthropicUrl": "https://qianfan.baidubce.com/anthropic/tokenplan/team/v1",
        "endpoints": {
          "chat": "https://qianfan.baidubce.com/v2/tokenplan/team",
          "responses": "https://qianfan.baidubce.com/v2/tokenplan/team",
          "anthropic": "https://qianfan.baidubce.com/anthropic/tokenplan/team/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://qianfan.baidubce.com/v2",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.bce.baidu.com/iam/#/iam/apikey/list",
        "anthropicUrl": "https://qianfan.baidubce.com/anthropic/v1",
        "endpoints": {
          "chat": "https://qianfan.baidubce.com/v2",
          "responses": "https://qianfan.baidubce.com/v2",
          "anthropic": "https://qianfan.baidubce.com/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "tencent-cloud",
    "name": "Tencent Cloud",
    "fullName": "Tencent Cloud",
    "kind": "chat",
    "baseUrl": "https://tokenhub.tencentmaas.com/plan/v3",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.cloud.tencent.com/tokenhub/tokenplan",
    "models": [],
    "category": "vendor",
    "website": "https://cloud.tencent.com/document/product/1823/130060",
    "note": "Token Plan · pay as you go",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://tokenhub.tencentmaas.com/plan/anthropic/v1",
    "endpoints": {
      "chat": "https://tokenhub.tencentmaas.com/plan/v3",
      "responses": "https://tokenhub.tencentmaas.com/plan/v3",
      "anthropic": "https://tokenhub.tencentmaas.com/plan/anthropic/v1"
    },
    "regions": [
      {
        "id": "plan",
        "name": "Plan · China",
        "kind": "chat",
        "baseUrl": "https://tokenhub.tencentmaas.com/plan/v3",
        "npm": "@ai-sdk/openai-compatible",
        "models": [
          {
            "id": "tc-code-latest",
            "name": "tc-code-latest"
          },
          {
            "id": "auto",
            "name": "auto"
          },
          {
            "id": "hy4",
            "name": "hy4"
          },
          {
            "id": "hy4-flash",
            "name": "hy4-flash"
          },
          {
            "id": "hy3",
            "name": "hy3"
          },
          {
            "id": "glm-5.4",
            "name": "glm-5.4"
          },
          {
            "id": "glm-5.3",
            "name": "glm-5.3"
          },
          {
            "id": "glm-5.3-flash",
            "name": "glm-5.3-flash"
          },
          {
            "id": "glm-5.3-flashx",
            "name": "glm-5.3-flashx"
          },
          {
            "id": "glm-5.2",
            "name": "glm-5.2"
          },
          {
            "id": "kimi-k3.1-pro",
            "name": "kimi-k3.1-pro"
          },
          {
            "id": "kimi-k3.1-pro-highspeed",
            "name": "kimi-k3.1-pro-highspeed"
          },
          {
            "id": "kimi-k3",
            "name": "kimi-k3"
          },
          {
            "id": "kimi-k2.7-code",
            "name": "kimi-k2.7-code"
          },
          {
            "id": "kimi-k2.7-code-highspeed",
            "name": "kimi-k2.7-code-highspeed"
          },
          {
            "id": "kimi-k2.6",
            "name": "kimi-k2.6"
          },
          {
            "id": "deepseek-v4.1-flash-1017",
            "name": "deepseek-v4.1-flash-1017"
          },
          {
            "id": "deepseek-v4.1-flash",
            "name": "deepseek-v4.1-flash"
          },
          {
            "id": "deepseek-v4-pro",
            "name": "deepseek-v4-pro"
          },
          {
            "id": "deepseek-v4-pro-0813",
            "name": "deepseek-v4-pro-0813"
          },
          {
            "id": "deepseek-v4-pro-202606",
            "name": "deepseek-v4-pro-202606"
          },
          {
            "id": "minimax-m3.1-flash",
            "name": "minimax-m3.1-flash"
          },
          {
            "id": "minimax-m3",
            "name": "minimax-m3"
          },
          {
            "id": "mimo-v2.6-pro",
            "name": "mimo-v2.6-pro"
          },
          {
            "id": "mimo-v2.6-flash",
            "name": "mimo-v2.6-flash"
          }
        ],
        "keysUrl": "https://console.cloud.tencent.com/tokenhub/tokenplan",
        "anthropicUrl": "https://tokenhub.tencentmaas.com/plan/anthropic/v1",
        "endpoints": {
          "chat": "https://tokenhub.tencentmaas.com/plan/v3",
          "responses": "https://tokenhub.tencentmaas.com/plan/v3",
          "anthropic": "https://tokenhub.tencentmaas.com/plan/anthropic/v1"
        }
      },
      {
        "id": "cn",
        "name": "Pay as you go · China",
        "kind": "chat",
        "baseUrl": "https://tokenhub.tencentmaas.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.cloud.tencent.com/tokenhub/apikey",
        "anthropicUrl": "https://tokenhub.tencentmaas.com/v1",
        "endpoints": {
          "chat": "https://tokenhub.tencentmaas.com/v1",
          "responses": "https://tokenhub.tencentmaas.com/v1",
          "anthropic": "https://tokenhub.tencentmaas.com/v1"
        }
      },
      {
        "id": "intl",
        "name": "Pay as you go · Global",
        "kind": "chat",
        "baseUrl": "https://tokenhub-intl.tencentmaas.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.tencentcloud.com/tokenhub/apikey",
        "anthropicUrl": "https://tokenhub-intl.tencentmaas.com/v1",
        "endpoints": {
          "chat": "https://tokenhub-intl.tencentmaas.com/v1",
          "responses": "https://tokenhub-intl.tencentmaas.com/v1",
          "anthropic": "https://tokenhub-intl.tencentmaas.com/v1"
        }
      },
      {
        "id": "enterprise-intl",
        "name": "Enterprise plan · Global",
        "kind": "chat",
        "baseUrl": "https://tokenhub-intl.tencentmaas.com/plan/v3",
        "npm": "@ai-sdk/openai-compatible",
        "models": [
          {
            "id": "auto",
            "name": "auto"
          },
          {
            "id": "hy4",
            "name": "hy4"
          },
          {
            "id": "hy4-flash",
            "name": "hy4-flash"
          },
          {
            "id": "glm-5.3",
            "name": "glm-5.3"
          },
          {
            "id": "glm-5.3-flash",
            "name": "glm-5.3-flash"
          },
          {
            "id": "glm-5.3-flashx",
            "name": "glm-5.3-flashx"
          },
          {
            "id": "glm-5.2",
            "name": "glm-5.2"
          },
          {
            "id": "kimi-k3.1-pro",
            "name": "kimi-k3.1-pro"
          },
          {
            "id": "kimi-k3.1-pro-highspeed",
            "name": "kimi-k3.1-pro-highspeed"
          },
          {
            "id": "kimi-k3",
            "name": "kimi-k3"
          },
          {
            "id": "kimi-k2.7-code",
            "name": "kimi-k2.7-code"
          },
          {
            "id": "kimi-k2.7-code-highspeed",
            "name": "kimi-k2.7-code-highspeed"
          },
          {
            "id": "deepseek-v4.1-flash-1017",
            "name": "deepseek-v4.1-flash-1017"
          },
          {
            "id": "deepseek-v4.1-flash",
            "name": "deepseek-v4.1-flash"
          },
          {
            "id": "deepseek-v4-pro",
            "name": "deepseek-v4-pro"
          },
          {
            "id": "deepseek-v4-pro-0813",
            "name": "deepseek-v4-pro-0813"
          },
          {
            "id": "deepseek-v4-pro-202606",
            "name": "deepseek-v4-pro-202606"
          },
          {
            "id": "minimax-m3.1-flash",
            "name": "minimax-m3.1-flash"
          },
          {
            "id": "minimax-m3",
            "name": "minimax-m3"
          },
          {
            "id": "mimo-v2.6-pro",
            "name": "mimo-v2.6-pro"
          },
          {
            "id": "mimo-v2.6-flash",
            "name": "mimo-v2.6-flash"
          }
        ],
        "keysUrl": "https://console.tencentcloud.com/tokenhub/tokenplan",
        "anthropicUrl": "https://tokenhub-intl.tencentmaas.com/plan/anthropic/v1",
        "endpoints": {
          "chat": "https://tokenhub-intl.tencentmaas.com/plan/v3",
          "responses": "https://tokenhub-intl.tencentmaas.com/plan/v3",
          "anthropic": "https://tokenhub-intl.tencentmaas.com/plan/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "huaweicloud",
    "name": "Huawei Cloud",
    "fullName": "Huawei Cloud MaaS",
    "kind": "chat",
    "baseUrl": "https://api.modelarts-maas.com/plan/v2",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.huaweicloud.com/modelarts/?#/model-studio/authmanage",
    "models": [
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.1",
        "name": "glm-5.1"
      },
      {
        "id": "kimi-k2.6",
        "name": "kimi-k2.6"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4-flash",
        "name": "deepseek-v4-flash"
      }
    ],
    "category": "vendor",
    "website": "https://support.huaweicloud.com/Token-plan-maas/tokenplan-maas-0001.html",
    "note": "Token Plan · 西南-贵阳一",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.modelarts-maas.com/plan/anthropic/v1",
    "endpoints": {
      "chat": "https://api.modelarts-maas.com/plan/v2",
      "anthropic": "https://api.modelarts-maas.com/plan/anthropic/v1"
    },
    "regions": [
      {
        "id": "plan",
        "name": "Token Plan",
        "kind": "chat",
        "baseUrl": "https://api.modelarts-maas.com/plan/v2",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.huaweicloud.com/modelarts/?#/model-studio/authmanage",
        "anthropicUrl": "https://api.modelarts-maas.com/plan/anthropic/v1",
        "endpoints": {
          "chat": "https://api.modelarts-maas.com/plan/v2",
          "anthropic": "https://api.modelarts-maas.com/plan/anthropic/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://api.modelarts-maas.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.huaweicloud.com/modelarts/?#/model-studio/authmanage",
        "anthropicUrl": "https://api.modelarts-maas.com/anthropic/v1",
        "endpoints": {
          "chat": "https://api.modelarts-maas.com/openai/v1",
          "anthropic": "https://api.modelarts-maas.com/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "volcengine",
    "name": "Volcengine Ark",
    "fullName": "Volcengine Ark",
    "kind": "chat",
    "baseUrl": "https://ark.cn-beijing.volces.com/api/coding/v3",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://ark.volcengine.com/region:cn-beijing/apikey",
    "models": [],
    "category": "vendor",
    "website": "https://www.volcengine.com/docs/82379/1925114",
    "note": "火山方舟 · Coding / Agent Plan",
    "noKey": false,
    "noList": true,
    "anthropicUrl": "https://ark.cn-beijing.volces.com/api/coding/v1",
    "endpoints": {
      "chat": "https://ark.cn-beijing.volces.com/api/coding/v3",
      "responses": "https://ark.cn-beijing.volces.com/api/coding/v3",
      "anthropic": "https://ark.cn-beijing.volces.com/api/coding/v1"
    },
    "regions": [
      {
        "id": "coding",
        "name": "Coding Plan",
        "kind": "chat",
        "baseUrl": "https://ark.cn-beijing.volces.com/api/coding/v3",
        "npm": "@ai-sdk/openai-compatible",
        "models": [
          {
            "id": "ark-code-latest",
            "name": "ark-code-latest"
          },
          {
            "id": "doubao-seed-evolving",
            "name": "doubao-seed-evolving"
          },
          {
            "id": "doubao-seed-2.1-pro",
            "name": "doubao-seed-2.1-pro"
          },
          {
            "id": "doubao-seed-2.1-lite",
            "name": "doubao-seed-2.1-lite"
          },
          {
            "id": "doubao-seed-2.0-mini",
            "name": "doubao-seed-2.0-mini"
          },
          {
            "id": "glm-5.4",
            "name": "glm-5.4"
          },
          {
            "id": "glm-5.3-flash",
            "name": "glm-5.3-flash"
          },
          {
            "id": "glm-5.3",
            "name": "glm-5.3"
          },
          {
            "id": "deepseek-v4.1-flash-1214",
            "name": "deepseek-v4.1-flash-1214"
          },
          {
            "id": "deepseek-v4.1-flash-economy",
            "name": "deepseek-v4.1-flash-economy"
          },
          {
            "id": "deepseek-v4-flash",
            "name": "deepseek-v4-flash"
          },
          {
            "id": "deepseek-v4-pro",
            "name": "deepseek-v4-pro"
          },
          {
            "id": "kimi-k3.1-pro",
            "name": "kimi-k3.1-pro"
          },
          {
            "id": "kimi-k2.8-preview",
            "name": "kimi-k2.8-preview"
          }
        ],
        "keysUrl": "https://ark.volcengine.com/region:cn-beijing/apikey",
        "anthropicUrl": "https://ark.cn-beijing.volces.com/api/coding/v1",
        "endpoints": {
          "chat": "https://ark.cn-beijing.volces.com/api/coding/v3",
          "responses": "https://ark.cn-beijing.volces.com/api/coding/v3",
          "anthropic": "https://ark.cn-beijing.volces.com/api/coding/v1"
        }
      },
      {
        "id": "agent",
        "name": "Agent Plan",
        "kind": "chat",
        "baseUrl": "https://ark.cn-beijing.volces.com/api/plan/v3",
        "npm": "@ai-sdk/openai-compatible",
        "models": [
          {
            "id": "ark-code-latest",
            "name": "ark-code-latest"
          },
          {
            "id": "doubao-seed-2.0-mini",
            "name": "doubao-seed-2.0-mini"
          },
          {
            "id": "doubao-seed-2.1-lite",
            "name": "doubao-seed-2.1-lite"
          },
          {
            "id": "deepseek-v4-flash",
            "name": "deepseek-v4-flash"
          },
          {
            "id": "glm-5.3-flash",
            "name": "glm-5.3-flash"
          },
          {
            "id": "doubao-seed-2.1-pro",
            "name": "doubao-seed-2.1-pro"
          },
          {
            "id": "doubao-seed-evolving",
            "name": "doubao-seed-evolving"
          },
          {
            "id": "minimax-m4",
            "name": "minimax-m4"
          },
          {
            "id": "glm-5.4",
            "name": "glm-5.4"
          },
          {
            "id": "glm-5.3",
            "name": "glm-5.3"
          },
          {
            "id": "kimi-k2.8-preview",
            "name": "kimi-k2.8-preview"
          },
          {
            "id": "deepseek-v4-pro",
            "name": "deepseek-v4-pro"
          },
          {
            "id": "kimi-k3.1-pro",
            "name": "kimi-k3.1-pro"
          },
          {
            "id": "deepseek-v4.1-flash-1214",
            "name": "deepseek-v4.1-flash-1214"
          },
          {
            "id": "deepseek-v4.1-flash-economy",
            "name": "deepseek-v4.1-flash-economy"
          }
        ],
        "keysUrl": "https://ark.volcengine.com/region:cn-beijing/apikey",
        "anthropicUrl": "https://ark.cn-beijing.volces.com/api/plan/v1",
        "endpoints": {
          "chat": "https://ark.cn-beijing.volces.com/api/plan/v3",
          "responses": "https://ark.cn-beijing.volces.com/api/plan/v3",
          "anthropic": "https://ark.cn-beijing.volces.com/api/plan/v1"
        }
      },
      {
        "id": "api",
        "name": "Pay as you go",
        "kind": "chat",
        "baseUrl": "https://ark.cn-beijing.volces.com/api/v3",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://ark.volcengine.com/region:cn-beijing/apikey",
        "endpoints": {
          "chat": "https://ark.cn-beijing.volces.com/api/v3",
          "responses": "https://ark.cn-beijing.volces.com/api/v3"
        }
      }
    ]
  },
  {
    "id": "qwen",
    "name": "Qwen",
    "fullName": "Qwen",
    "kind": "chat",
    "baseUrl": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://modelstudio.console.alibabacloud.com/?tab=playground#/api-key",
    "models": [],
    "category": "vendor",
    "website": "https://modelstudio.console.alibabacloud.com",
    "note": "DashScope · intl",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://dashscope-intl.aliyuncs.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      "anthropic": "https://dashscope-intl.aliyuncs.com/apps/anthropic/v1"
    }
  },
  {
    "id": "qwen-cn",
    "name": "Qwen (China)",
    "fullName": "Qwen (China)",
    "kind": "chat",
    "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://bailian.console.aliyun.com/?tab=model#/api-key",
    "models": [],
    "category": "vendor",
    "website": "https://bailian.console.aliyun.com",
    "note": "DashScope · China",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://dashscope.aliyuncs.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://dashscope.aliyuncs.com/compatible-mode/v1",
      "anthropic": "https://dashscope.aliyuncs.com/apps/anthropic/v1"
    }
  },
  {
    "id": "qwen-token-plan",
    "name": "Qwen Plan",
    "fullName": "Qwen Token Plan",
    "kind": "chat",
    "baseUrl": "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://platform.qianwenai.com/home/analytics/token-plan/individual",
    "models": [
      {
        "id": "auto",
        "name": "auto"
      },
      {
        "id": "qwen4-max",
        "name": "qwen4-max"
      },
      {
        "id": "qwen4-max-preview",
        "name": "qwen4-max-preview"
      },
      {
        "id": "qwen3.8-max",
        "name": "qwen3.8-max"
      },
      {
        "id": "qwen3.8-flash",
        "name": "qwen3.8-flash"
      },
      {
        "id": "qwen3.7-max",
        "name": "qwen3.7-max"
      },
      {
        "id": "qwen3.7-plus",
        "name": "qwen3.7-plus"
      },
      {
        "id": "qwen3.6-flash",
        "name": "qwen3.6-flash"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4.1-flash-1017",
        "name": "deepseek-v4.1-flash-1017"
      },
      {
        "id": "deepseek-v4-pro",
        "name": "deepseek-v4-pro"
      },
      {
        "id": "deepseek-v4-pro-0813",
        "name": "deepseek-v4-pro-0813"
      },
      {
        "id": "deepseek-v4-flash-0731",
        "name": "deepseek-v4-flash-0731"
      },
      {
        "id": "glm-5.4",
        "name": "glm-5.4"
      },
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.2",
        "name": "glm-5.2"
      }
    ],
    "category": "vendor",
    "website": "https://platform.qianwenai.com/docs/token-plan/overview",
    "note": "Qwen AI platform · subscription",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://token-plan.maas.qianwenaiapi.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1",
      "anthropic": "https://token-plan.maas.qianwenaiapi.com/apps/anthropic/v1"
    }
  },
  {
    "id": "bailian-token-plan",
    "name": "Bailian Plan",
    "fullName": "Bailian Token Plan",
    "kind": "chat",
    "baseUrl": "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://bailian.console.aliyun.com/cn-beijing/subscription/token-plan/personal",
    "models": [
      {
        "id": "auto",
        "name": "auto"
      },
      {
        "id": "qwen4-max",
        "name": "qwen4-max"
      },
      {
        "id": "qwen4-max-preview",
        "name": "qwen4-max-preview"
      },
      {
        "id": "qwen3.8-max",
        "name": "qwen3.8-max"
      },
      {
        "id": "qwen3.8-flash",
        "name": "qwen3.8-flash"
      },
      {
        "id": "qwen3.7-max",
        "name": "qwen3.7-max"
      },
      {
        "id": "qwen3.7-plus",
        "name": "qwen3.7-plus"
      },
      {
        "id": "qwen3.6-flash",
        "name": "qwen3.6-flash"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4.1-flash-1017",
        "name": "deepseek-v4.1-flash-1017"
      },
      {
        "id": "deepseek-v4-pro",
        "name": "deepseek-v4-pro"
      },
      {
        "id": "deepseek-v4-pro-0813",
        "name": "deepseek-v4-pro-0813"
      },
      {
        "id": "deepseek-v4-flash-0731",
        "name": "deepseek-v4-flash-0731"
      },
      {
        "id": "glm-5.4",
        "name": "glm-5.4"
      },
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.2",
        "name": "glm-5.2"
      }
    ],
    "category": "vendor",
    "website": "https://help.aliyun.com/zh/model-studio/token-plan-overview",
    "note": "Alibaba Cloud Bailian · subscription",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
      "responses": "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
      "anthropic": "https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic/v1"
    }
  },
  {
    "id": "alibaba-token-plan",
    "name": "Alibaba Plan",
    "fullName": "Alibaba Cloud Token Plan",
    "kind": "chat",
    "baseUrl": "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://modelstudio.console.alibabacloud.com/ap-southeast-1/?tab=globalset#/efm/token_plan",
    "models": [
      {
        "id": "auto",
        "name": "auto"
      },
      {
        "id": "qwen4-max",
        "name": "qwen4-max"
      },
      {
        "id": "qwen4-max-preview",
        "name": "qwen4-max-preview"
      },
      {
        "id": "qwen3.8-max",
        "name": "qwen3.8-max"
      },
      {
        "id": "qwen3.8-flash",
        "name": "qwen3.8-flash"
      },
      {
        "id": "qwen3.7-max",
        "name": "qwen3.7-max"
      },
      {
        "id": "qwen3.7-plus",
        "name": "qwen3.7-plus"
      },
      {
        "id": "qwen3.6-flash",
        "name": "qwen3.6-flash"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4.1-flash-1017",
        "name": "deepseek-v4.1-flash-1017"
      },
      {
        "id": "deepseek-v4-pro",
        "name": "deepseek-v4-pro"
      },
      {
        "id": "deepseek-v4-pro-0813",
        "name": "deepseek-v4-pro-0813"
      },
      {
        "id": "deepseek-v4-flash-0731",
        "name": "deepseek-v4-flash-0731"
      },
      {
        "id": "glm-5.4",
        "name": "glm-5.4"
      },
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.2",
        "name": "glm-5.2"
      }
    ],
    "category": "vendor",
    "website": "https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-quick-start",
    "note": "Alibaba Cloud Model Studio · subscription",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1",
      "anthropic": "https://token-plan.ap-southeast-1.maas.aliyuncs.com/apps/anthropic/v1"
    }
  },
  {
    "id": "qwencloud-token-plan",
    "name": "Qwen Cloud Plan",
    "fullName": "Qwen Cloud Token Plan",
    "kind": "chat",
    "baseUrl": "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://home.qwencloud.com/analytics/token-plan/individual",
    "models": [
      {
        "id": "auto",
        "name": "auto"
      },
      {
        "id": "qwen4-max",
        "name": "qwen4-max"
      },
      {
        "id": "qwen4-max-preview",
        "name": "qwen4-max-preview"
      },
      {
        "id": "qwen3.8-max",
        "name": "qwen3.8-max"
      },
      {
        "id": "qwen3.8-flash",
        "name": "qwen3.8-flash"
      },
      {
        "id": "qwen3.7-max",
        "name": "qwen3.7-max"
      },
      {
        "id": "qwen3.7-plus",
        "name": "qwen3.7-plus"
      },
      {
        "id": "qwen3.6-flash",
        "name": "qwen3.6-flash"
      },
      {
        "id": "deepseek-v4.1-flash",
        "name": "deepseek-v4.1-flash"
      },
      {
        "id": "deepseek-v4.1-flash-1017",
        "name": "deepseek-v4.1-flash-1017"
      },
      {
        "id": "deepseek-v4-pro",
        "name": "deepseek-v4-pro"
      },
      {
        "id": "deepseek-v4-pro-0813",
        "name": "deepseek-v4-pro-0813"
      },
      {
        "id": "deepseek-v4-flash-0731",
        "name": "deepseek-v4-flash-0731"
      },
      {
        "id": "glm-5.4",
        "name": "glm-5.4"
      },
      {
        "id": "glm-5.3",
        "name": "glm-5.3"
      },
      {
        "id": "glm-5.2",
        "name": "glm-5.2"
      }
    ],
    "category": "vendor",
    "website": "https://docs.qwencloud.com/token-plan/overview",
    "note": "Qwen Cloud · subscription",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://token-plan.maas.qwencloudapi.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1",
      "anthropic": "https://token-plan.maas.qwencloudapi.com/apps/anthropic/v1"
    }
  },
  {
    "id": "qwencloud",
    "name": "Qwen Cloud",
    "fullName": "Qwen Cloud",
    "kind": "chat",
    "baseUrl": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://home.qwencloud.com/api-keys",
    "models": [],
    "category": "vendor",
    "website": "https://docs.qwencloud.com/developer-guides/getting-started/regions",
    "note": "Qwen Cloud · pay as you go",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1",
    "endpoints": {
      "chat": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
      "anthropic": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1"
    },
    "regions": [
      {
        "id": "ap-southeast-1",
        "name": "ap-southeast-1",
        "kind": "chat",
        "baseUrl": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://ap-southeast-1.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      },
      {
        "id": "us-east-1",
        "name": "us-east-1",
        "kind": "chat",
        "baseUrl": "https://us-east-1.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://us-east-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://us-east-1.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://us-east-1.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      },
      {
        "id": "eu-central-1",
        "name": "eu-central-1",
        "kind": "chat",
        "baseUrl": "https://eu-central-1.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://eu-central-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://eu-central-1.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://eu-central-1.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      },
      {
        "id": "ap-northeast-1",
        "name": "ap-northeast-1",
        "kind": "chat",
        "baseUrl": "https://ap-northeast-1.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://ap-northeast-1.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://ap-northeast-1.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://ap-northeast-1.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      },
      {
        "id": "cn-hongkong",
        "name": "cn-hongkong",
        "kind": "chat",
        "baseUrl": "https://cn-hongkong.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://cn-hongkong.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://cn-hongkong.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://cn-hongkong.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      },
      {
        "id": "cn-beijing",
        "name": "cn-beijing",
        "kind": "chat",
        "baseUrl": "https://cn-beijing.maas.qwencloudapi.com/compatible-mode/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://home.qwencloud.com/api-keys",
        "anthropicUrl": "https://cn-beijing.maas.qwencloudapi.com/apps/anthropic/v1",
        "endpoints": {
          "chat": "https://cn-beijing.maas.qwencloudapi.com/compatible-mode/v1",
          "anthropic": "https://cn-beijing.maas.qwencloudapi.com/apps/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "mistral",
    "name": "Mistral",
    "fullName": "Mistral",
    "kind": "chat",
    "baseUrl": "https://api.mistral.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.mistral.ai/api-keys",
    "models": [
      {
        "id": "mistral-large-latest",
        "name": "Mistral Large"
      }
    ],
    "category": "vendor",
    "website": "https://console.mistral.ai",
    "note": "API key or Vibe plan",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.mistral.ai/v1",
      "responses": "https://api.mistral.ai/v1"
    }
  },
  {
    "id": "voyage",
    "name": "Voyage AI",
    "fullName": "Voyage AI",
    "kind": "chat",
    "baseUrl": "https://api.voyageai.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://dashboard.voyageai.com/organization/api-keys",
    "models": [],
    "category": "vendor",
    "website": "https://docs.voyageai.com",
    "noKey": false,
    "noList": true,
    "endpoints": {
      "chat": "https://api.voyageai.com/v1"
    }
  },
  {
    "id": "groq",
    "name": "Groq",
    "fullName": "Groq",
    "kind": "chat",
    "baseUrl": "https://api.groq.com/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.groq.com/keys",
    "models": [
      {
        "id": "llama-3.3-70b-versatile",
        "name": "Llama 3.3 70B"
      }
    ],
    "category": "vendor",
    "website": "https://console.groq.com",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.groq.com/openai/v1",
      "responses": "https://api.groq.com/openai/v1"
    }
  },
  {
    "id": "bedrock",
    "name": "Amazon Bedrock",
    "fullName": "Amazon Bedrock",
    "kind": "chat",
    "baseUrl": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
    "models": [
      {
        "id": "global.anthropic.claude-opus-5-5",
        "name": "global.anthropic.claude-opus-5-5"
      },
      {
        "id": "global.anthropic.claude-opus-5-6",
        "name": "global.anthropic.claude-opus-5-6"
      },
      {
        "id": "global.anthropic.claude-sonnet-5-6",
        "name": "global.anthropic.claude-sonnet-5-6"
      },
      {
        "id": "global.anthropic.claude-haiku-5-5",
        "name": "global.anthropic.claude-haiku-5-5"
      },
      {
        "id": "global.anthropic.claude-sonnet-5-5",
        "name": "global.anthropic.claude-sonnet-5-5"
      },
      {
        "id": "global.anthropic.claude-sonnet-5",
        "name": "global.anthropic.claude-sonnet-5"
      },
      {
        "id": "global.anthropic.claude-opus-5",
        "name": "global.anthropic.claude-opus-5"
      },
      {
        "id": "global.anthropic.claude-fable-5-2",
        "name": "global.anthropic.claude-fable-5-2"
      },
      {
        "id": "global.anthropic.claude-fable-5-1",
        "name": "global.anthropic.claude-fable-5-1"
      },
      {
        "id": "global.anthropic.claude-opus-4-8",
        "name": "global.anthropic.claude-opus-4-8"
      },
      {
        "id": "global.anthropic.claude-opus-4-7",
        "name": "global.anthropic.claude-opus-4-7"
      },
      {
        "id": "global.anthropic.claude-haiku-4-5-20251001-v1:0",
        "name": "global.anthropic.claude-haiku-4-5-20251001-v1:0"
      },
      {
        "id": "global.openai.gpt-6.3-astra",
        "name": "global.openai.gpt-6.3-astra"
      },
      {
        "id": "global.openai.gpt-6.2-sol",
        "name": "global.openai.gpt-6.2-sol"
      },
      {
        "id": "global.openai.gpt-6-astra",
        "name": "global.openai.gpt-6-astra"
      },
      {
        "id": "global.openai.gpt-6-sol",
        "name": "global.openai.gpt-6-sol"
      },
      {
        "id": "global.openai.gpt-6-luna",
        "name": "global.openai.gpt-6-luna"
      },
      {
        "id": "openai.gpt-oss-120b-1:0",
        "name": "openai.gpt-oss-120b-1:0"
      },
      {
        "id": "openai.gpt-oss-20b-1:0",
        "name": "openai.gpt-oss-20b-1:0"
      },
      {
        "id": "qwen.qwen3-coder-480b-a35b-v1:0",
        "name": "qwen.qwen3-coder-480b-a35b-v1:0"
      },
      {
        "id": "deepseek.v3.2",
        "name": "deepseek.v3.2"
      },
      {
        "id": "moonshotai.kimi-k2.5",
        "name": "moonshotai.kimi-k2.5"
      },
      {
        "id": "zai.glm-5",
        "name": "zai.glm-5"
      },
      {
        "id": "minimax.minimax-m2.5",
        "name": "minimax.minimax-m2.5"
      }
    ],
    "category": "vendor",
    "website": "https://aws.amazon.com/bedrock/",
    "note": "Bedrock API key",
    "noKey": false,
    "noList": true,
    "anthropicUrl": "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic/v1",
    "endpoints": {
      "chat": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
      "responses": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
      "anthropic": "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic/v1"
    },
    "regions": [
      {
        "id": "us-east-1",
        "name": "us-east-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "us-east-2",
        "name": "us-east-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.us-east-2.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.us-east-2.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.us-east-2.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.us-east-2.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.us-east-2.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "us-west-2",
        "name": "us-west-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.us-west-2.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.us-west-2.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "eu-central-1",
        "name": "eu-central-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.eu-central-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.eu-central-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.eu-central-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.eu-central-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.eu-central-1.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "eu-west-1",
        "name": "eu-west-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.eu-west-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.eu-west-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.eu-west-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.eu-west-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.eu-west-1.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "eu-west-3",
        "name": "eu-west-3",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.eu-west-3.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.eu-west-3.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.eu-west-3.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.eu-west-3.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.eu-west-3.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "ap-northeast-1",
        "name": "ap-northeast-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.ap-northeast-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.ap-northeast-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.ap-northeast-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.ap-northeast-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.ap-northeast-1.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-1",
        "name": "ap-southeast-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.ap-southeast-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.ap-southeast-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.ap-southeast-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.ap-southeast-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.ap-southeast-1.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-2",
        "name": "ap-southeast-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.ap-southeast-2.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.ap-southeast-2.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.ap-southeast-2.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.ap-southeast-2.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.ap-southeast-2.amazonaws.com/anthropic/v1"
        }
      },
      {
        "id": "ap-south-1",
        "name": "ap-south-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-runtime.ap-south-1.amazonaws.com/openai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-runtime.ap-south-1.amazonaws.com/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-runtime.ap-south-1.amazonaws.com/openai/v1",
          "responses": "https://bedrock-runtime.ap-south-1.amazonaws.com/openai/v1",
          "anthropic": "https://bedrock-runtime.ap-south-1.amazonaws.com/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "bedrock-mantle",
    "name": "Bedrock Mantle",
    "fullName": "Amazon Bedrock (Mantle)",
    "kind": "chat",
    "baseUrl": "https://bedrock-mantle.us-east-1.api.aws/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
    "models": [],
    "category": "vendor",
    "website": "https://docs.aws.amazon.com/bedrock/latest/userguide/endpoints.html",
    "note": "Bedrock API key",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://bedrock-mantle.us-east-1.api.aws/anthropic/v1",
    "endpoints": {
      "chat": "https://bedrock-mantle.us-east-1.api.aws/v1",
      "responses": "https://bedrock-mantle.us-east-1.api.aws/v1",
      "anthropic": "https://bedrock-mantle.us-east-1.api.aws/anthropic/v1"
    },
    "regions": [
      {
        "id": "us-east-1",
        "name": "us-east-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.us-east-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.us-east-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.us-east-1.api.aws/v1",
          "responses": "https://bedrock-mantle.us-east-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.us-east-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "us-east-2",
        "name": "us-east-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.us-east-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.us-east-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.us-east-2.api.aws/v1",
          "responses": "https://bedrock-mantle.us-east-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.us-east-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "us-west-2",
        "name": "us-west-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.us-west-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.us-west-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.us-west-2.api.aws/v1",
          "responses": "https://bedrock-mantle.us-west-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.us-west-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-central-1",
        "name": "eu-central-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-central-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-central-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-central-1.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-central-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-central-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-central-2",
        "name": "eu-central-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-central-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-central-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-central-2.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-central-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-central-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-north-1",
        "name": "eu-north-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-north-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-north-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-north-1.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-north-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-north-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-south-1",
        "name": "eu-south-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-south-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-south-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-south-1.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-south-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-south-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-west-1",
        "name": "eu-west-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-west-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-west-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-west-1.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-west-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-west-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "eu-west-2",
        "name": "eu-west-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.eu-west-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.eu-west-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.eu-west-2.api.aws/v1",
          "responses": "https://bedrock-mantle.eu-west-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.eu-west-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-northeast-1",
        "name": "ap-northeast-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-northeast-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-northeast-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-northeast-1.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-northeast-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-northeast-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-northeast-2",
        "name": "ap-northeast-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-northeast-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-northeast-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-northeast-2.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-northeast-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-northeast-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-south-1",
        "name": "ap-south-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-south-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-south-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-south-1.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-south-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-south-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-1",
        "name": "ap-southeast-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-southeast-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-southeast-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-southeast-1.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-southeast-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-southeast-1.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-2",
        "name": "ap-southeast-2",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-southeast-2.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-southeast-2.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-southeast-2.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-southeast-2.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-southeast-2.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-3",
        "name": "ap-southeast-3",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-southeast-3.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-southeast-3.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-southeast-3.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-southeast-3.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-southeast-3.api.aws/anthropic/v1"
        }
      },
      {
        "id": "ap-southeast-4",
        "name": "ap-southeast-4",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.ap-southeast-4.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.ap-southeast-4.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.ap-southeast-4.api.aws/v1",
          "responses": "https://bedrock-mantle.ap-southeast-4.api.aws/v1",
          "anthropic": "https://bedrock-mantle.ap-southeast-4.api.aws/anthropic/v1"
        }
      },
      {
        "id": "sa-east-1",
        "name": "sa-east-1",
        "kind": "chat",
        "baseUrl": "https://bedrock-mantle.sa-east-1.api.aws/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://console.aws.amazon.com/bedrock/home#/api-keys",
        "anthropicUrl": "https://bedrock-mantle.sa-east-1.api.aws/anthropic/v1",
        "endpoints": {
          "chat": "https://bedrock-mantle.sa-east-1.api.aws/v1",
          "responses": "https://bedrock-mantle.sa-east-1.api.aws/v1",
          "anthropic": "https://bedrock-mantle.sa-east-1.api.aws/anthropic/v1"
        }
      }
    ]
  },
  {
    "id": "azure",
    "name": "Azure OpenAI",
    "fullName": "Azure OpenAI",
    "kind": "chat",
    "baseUrl": "https://<resource>.openai.azure.com/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://portal.azure.com/#view/Microsoft_Azure_ProjectOxford/CognitiveServicesHub/~/OpenAI",
    "models": [],
    "category": "vendor",
    "website": "https://ai.azure.com",
    "note": "your resource's endpoint and key",
    "noKey": false,
    "noList": false,
    "endpointHint": "Your resource's endpoint, from Keys and Endpoint in the Azure portal. Once added, magpie asks the resource for its deployments with this key, over its v1 API; the deployments' names are the model ids.",
    "endpoints": {}
  },
  {
    "id": "ollama-cloud",
    "name": "Ollama Cloud",
    "fullName": "Ollama Cloud",
    "kind": "chat",
    "baseUrl": "https://ollama.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://ollama.com/settings/keys",
    "models": [],
    "category": "vendor",
    "website": "https://docs.ollama.com/cloud",
    "note": "cloud models, with an API key",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://ollama.com/v1",
    "endpoints": {
      "chat": "https://ollama.com/v1",
      "anthropic": "https://ollama.com/v1"
    }
  },
  {
    "id": "nous",
    "name": "Nous Portal",
    "fullName": "Nous Portal",
    "kind": "chat",
    "baseUrl": "https://inference-api.nousresearch.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://portal.nousresearch.com",
    "models": [],
    "category": "vendor",
    "website": "https://portal.nousresearch.com",
    "note": "Nous Research · Hermes and other models",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://inference-api.nousresearch.com/v1"
    }
  },
  {
    "id": "perplexity",
    "name": "Perplexity",
    "fullName": "Perplexity",
    "kind": "chat",
    "baseUrl": "https://api.perplexity.ai/orchestrator/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.perplexity.ai/project/keys",
    "models": [],
    "category": "vendor",
    "website": "https://docs.perplexity.ai/docs/orchestrator/quickstart",
    "note": "Orchestrator API · Perplexity and other models",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.perplexity.ai/orchestrator/v1",
    "endpoints": {
      "chat": "https://api.perplexity.ai/orchestrator/v1",
      "anthropic": "https://api.perplexity.ai/orchestrator/v1"
    }
  },
  {
    "id": "openrouter",
    "name": "OpenRouter",
    "fullName": "OpenRouter",
    "kind": "chat",
    "baseUrl": "https://openrouter.ai/api/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://openrouter.ai/keys",
    "models": [
      {
        "id": "openrouter/auto",
        "name": "OpenRouter Auto"
      }
    ],
    "category": "relay",
    "website": "https://openrouter.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://openrouter.ai/api/v1",
    "endpoints": {
      "chat": "https://openrouter.ai/api/v1",
      "anthropic": "https://openrouter.ai/api/v1"
    }
  },
  {
    "id": "vercel",
    "name": "Vercel AI Gateway",
    "fullName": "Vercel AI Gateway",
    "kind": "chat",
    "baseUrl": "https://ai-gateway.vercel.sh/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys",
    "models": [],
    "category": "relay",
    "website": "https://vercel.com/docs/ai-gateway",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://ai-gateway.vercel.sh/v1",
    "endpoints": {
      "chat": "https://ai-gateway.vercel.sh/v1",
      "responses": "https://ai-gateway.vercel.sh/v1",
      "anthropic": "https://ai-gateway.vercel.sh/v1"
    }
  },
  {
    "id": "gmicloud",
    "name": "GMI Cloud",
    "fullName": "GMI Cloud",
    "kind": "chat",
    "baseUrl": "https://api.gmi-serving.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.gmicloud.ai",
    "models": [],
    "category": "relay",
    "website": "https://www.gmicloud.ai",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.gmi-serving.com/v1"
    }
  },
  {
    "id": "nebius",
    "name": "Nebius",
    "fullName": "Nebius Token Factory",
    "kind": "chat",
    "baseUrl": "https://api.tokenfactory.nebius.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://tokenfactory.nebius.com/project/api-keys",
    "models": [],
    "category": "relay",
    "website": "https://docs.tokenfactory.nebius.com",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.tokenfactory.nebius.com/v1"
    }
  },
  {
    "id": "synthetic",
    "name": "Synthetic",
    "fullName": "Synthetic",
    "kind": "chat",
    "baseUrl": "https://api.synthetic.new/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://synthetic.new/settings/api",
    "models": [],
    "category": "relay",
    "website": "https://dev.synthetic.new/docs/api/overview",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.synthetic.new/anthropic/v1",
    "endpoints": {
      "chat": "https://api.synthetic.new/openai/v1",
      "anthropic": "https://api.synthetic.new/anthropic/v1"
    }
  },
  {
    "id": "aiand",
    "name": "ai&",
    "fullName": "ai&",
    "kind": "chat",
    "baseUrl": "https://api.aiand.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.aiand.com",
    "models": [],
    "category": "relay",
    "website": "https://docs.aiand.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.aiand.com/v1",
    "endpoints": {
      "chat": "https://api.aiand.com/v1",
      "anthropic": "https://api.aiand.com/v1"
    }
  },
  {
    "id": "opencode-go",
    "name": "OpenCode Go",
    "fullName": "OpenCode Go",
    "kind": "chat",
    "baseUrl": "https://opencode.ai/inference/go/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://opencode.ai/auth",
    "models": [],
    "category": "relay",
    "website": "https://opencode.ai/docs/go",
    "note": "open coding models, $10/month",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://opencode.ai/inference/go/anthropic/v1",
    "endpoints": {
      "chat": "https://opencode.ai/inference/go/openai/v1",
      "responses": "https://opencode.ai/inference/go/openai/v1",
      "anthropic": "https://opencode.ai/inference/go/anthropic/v1"
    }
  },
  {
    "id": "clinepass",
    "name": "ClinePass",
    "fullName": "ClinePass",
    "kind": "chat",
    "baseUrl": "https://api.cline.bot/api/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://app.cline.bot",
    "models": [
      {
        "id": "cline-pass/glm-5.3",
        "name": "cline-pass/glm-5.3"
      },
      {
        "id": "cline-pass/glm-5.3-flash",
        "name": "cline-pass/glm-5.3-flash"
      },
      {
        "id": "cline-pass/kimi-k3",
        "name": "cline-pass/kimi-k3"
      },
      {
        "id": "cline-pass/deepseek-v4-pro",
        "name": "cline-pass/deepseek-v4-pro"
      },
      {
        "id": "cline-pass/deepseek-v4.1-flash",
        "name": "cline-pass/deepseek-v4.1-flash"
      },
      {
        "id": "cline-pass/mimo-v2.5",
        "name": "cline-pass/mimo-v2.5"
      },
      {
        "id": "cline-pass/mimo-v2.5-pro",
        "name": "cline-pass/mimo-v2.5-pro"
      },
      {
        "id": "cline-pass/minimax-m3",
        "name": "cline-pass/minimax-m3"
      },
      {
        "id": "cline-pass/muse-spark-1.3-contributor",
        "name": "cline-pass/muse-spark-1.3-contributor"
      },
      {
        "id": "cline-pass/qwen3.8-max",
        "name": "cline-pass/qwen3.8-max"
      },
      {
        "id": "cline-pass/qwen3.7-max",
        "name": "cline-pass/qwen3.7-max"
      },
      {
        "id": "cline-pass/qwen3.7-plus",
        "name": "cline-pass/qwen3.7-plus"
      }
    ],
    "category": "relay",
    "website": "https://docs.cline.bot/getting-started/clinepass",
    "note": "open coding models, $9.99/month",
    "noKey": false,
    "noList": false,
    "only": "cline-pass/",
    "endpoints": {
      "chat": "https://api.cline.bot/api/v1"
    }
  },
  {
    "id": "opencode-zen",
    "name": "OpenCode Zen",
    "fullName": "OpenCode Zen",
    "kind": "chat",
    "baseUrl": "https://opencode.ai/zen/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://opencode.ai/auth",
    "models": [],
    "category": "relay",
    "website": "https://opencode.ai/docs/zen",
    "keyHint": "optional: free models need no key",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "https://opencode.ai/zen/v1",
    "endpoints": {
      "chat": "https://opencode.ai/zen/v1",
      "responses": "https://opencode.ai/zen/v1",
      "anthropic": "https://opencode.ai/zen/v1"
    }
  },
  {
    "id": "kilo",
    "name": "Kilo Gateway",
    "fullName": "Kilo Gateway",
    "kind": "chat",
    "baseUrl": "https://api.kilo.ai/api/openrouter",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://app.kilo.ai",
    "models": [],
    "category": "relay",
    "website": "https://kilo.ai/docs/gateway",
    "note": "free models with no key",
    "keyHint": "optional: free models need no key",
    "noKey": true,
    "noList": false,
    "endpoints": {
      "chat": "https://api.kilo.ai/api/openrouter"
    }
  },
  {
    "id": "commandcode",
    "name": "Command Code",
    "fullName": "Command Code",
    "kind": "chat",
    "baseUrl": "https://api.commandcode.ai/provider/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://commandcode.ai/settings/keys",
    "models": [],
    "category": "relay",
    "website": "https://commandcode.ai/docs/provider",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.commandcode.ai/provider/v1",
    "endpoints": {
      "chat": "https://api.commandcode.ai/provider/v1",
      "responses": "https://api.commandcode.ai/provider/v1",
      "anthropic": "https://api.commandcode.ai/provider/v1"
    }
  },
  {
    "id": "together",
    "name": "Together AI",
    "fullName": "Together AI",
    "kind": "chat",
    "baseUrl": "https://api.together.xyz/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://api.together.ai/settings/api-keys",
    "models": [],
    "category": "relay",
    "website": "https://api.together.ai",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.together.xyz/v1"
    }
  },
  {
    "id": "fireworks",
    "name": "Fireworks",
    "fullName": "Fireworks",
    "kind": "chat",
    "baseUrl": "https://api.fireworks.ai/inference/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://app.fireworks.ai/settings/users/api-keys",
    "models": [],
    "category": "relay",
    "website": "https://fireworks.ai",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.fireworks.ai/inference/v1"
    }
  },
  {
    "id": "fireworks-nexus",
    "name": "Nexus",
    "fullName": "Fireworks Nexus",
    "kind": "chat",
    "baseUrl": "https://api.fireworks.ai/inference/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://nexus.fireworks.ai/settings/api-keys",
    "models": [
      {
        "id": "auto",
        "name": "auto"
      }
    ],
    "category": "relay",
    "website": "https://docs.fireworks.ai/nexus",
    "note": "Nexus Auto · Pro, Team, Enterprise",
    "noKey": false,
    "noList": true,
    "anthropicUrl": "https://api.fireworks.ai/inference/v1",
    "endpoints": {
      "chat": "https://api.fireworks.ai/inference/v1",
      "responses": "https://api.fireworks.ai/inference/v1",
      "anthropic": "https://api.fireworks.ai/inference/v1"
    }
  },
  {
    "id": "siliconflow",
    "name": "SiliconFlow",
    "fullName": "SiliconFlow",
    "kind": "chat",
    "baseUrl": "https://api.siliconflow.cn/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://cloud.siliconflow.cn/account/ak",
    "models": [],
    "category": "relay",
    "website": "https://cloud.siliconflow.cn",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api.siliconflow.cn/v1"
    },
    "regions": [
      {
        "id": "cn",
        "name": "China",
        "kind": "chat",
        "baseUrl": "https://api.siliconflow.cn/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://cloud.siliconflow.cn/account/ak",
        "endpoints": {
          "chat": "https://api.siliconflow.cn/v1"
        }
      },
      {
        "id": "intl",
        "name": "Global",
        "kind": "chat",
        "baseUrl": "https://api.siliconflow.com/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://cloud.siliconflow.com/account/ak",
        "endpoints": {
          "chat": "https://api.siliconflow.com/v1"
        }
      }
    ]
  },
  {
    "id": "nvidia",
    "name": "NVIDIA NIM",
    "fullName": "NVIDIA NIM",
    "kind": "chat",
    "baseUrl": "https://integrate.api.nvidia.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://build.nvidia.com/settings/api-keys",
    "models": [],
    "category": "relay",
    "website": "https://build.nvidia.com",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://integrate.api.nvidia.com/v1"
    }
  },
  {
    "id": "modelscope",
    "name": "ModelScope",
    "fullName": "ModelScope",
    "kind": "chat",
    "baseUrl": "https://api-inference.modelscope.cn/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://modelscope.cn/my/myaccesstoken",
    "models": [],
    "category": "relay",
    "website": "https://modelscope.cn/docs/model-service/API-Inference/intro",
    "note": "魔搭 · API-Inference",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "https://api-inference.modelscope.cn/v1",
      "responses": "https://api-inference.modelscope.cn/v1"
    },
    "regions": [
      {
        "id": "cn",
        "name": "China",
        "kind": "chat",
        "baseUrl": "https://api-inference.modelscope.cn/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://modelscope.cn/my/myaccesstoken",
        "endpoints": {
          "chat": "https://api-inference.modelscope.cn/v1",
          "responses": "https://api-inference.modelscope.cn/v1"
        }
      },
      {
        "id": "intl",
        "name": "Global",
        "kind": "chat",
        "baseUrl": "https://api-inference.modelscope.ai/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://modelscope.ai/my/myaccesstoken",
        "endpoints": {
          "chat": "https://api-inference.modelscope.ai/v1",
          "responses": "https://api-inference.modelscope.ai/v1"
        }
      }
    ]
  },
  {
    "id": "aihubmix",
    "name": "AiHubMix",
    "fullName": "AiHubMix",
    "kind": "chat",
    "baseUrl": "https://aihubmix.com/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.aihubmix.com/token",
    "models": [],
    "category": "relay",
    "website": "https://aihubmix.com",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://aihubmix.com/v1",
    "endpoints": {
      "chat": "https://aihubmix.com/v1",
      "anthropic": "https://aihubmix.com/v1"
    }
  },
  {
    "id": "pipellm",
    "name": "PipeLLM",
    "fullName": "PipeLLM",
    "kind": "chat",
    "baseUrl": "https://api.pipellm.ai/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://console.pipellm.ai",
    "models": [],
    "category": "relay",
    "website": "https://www.pipellm.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.pipellm.ai/v1",
    "endpoints": {
      "chat": "https://api.pipellm.ai/openai/v1",
      "responses": "https://api.pipellm.ai/v1",
      "anthropic": "https://api.pipellm.ai/v1"
    }
  },
  {
    "id": "302ai",
    "name": "302.AI",
    "fullName": "302.AI",
    "kind": "chat",
    "baseUrl": "https://api.302.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://302.ai/api-keys/list",
    "models": [],
    "category": "relay",
    "website": "https://302.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.302.ai/v1",
    "endpoints": {
      "chat": "https://api.302.ai/v1",
      "anthropic": "https://api.302.ai/v1"
    }
  },
  {
    "id": "cherryin",
    "name": "CherryIN",
    "fullName": "CherryIN",
    "kind": "chat",
    "baseUrl": "https://open.cherryin.ai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://open.cherryin.ai/console/token",
    "models": [],
    "category": "relay",
    "website": "https://open.cherryin.ai",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://open.cherryin.ai/v1",
    "endpoints": {
      "chat": "https://open.cherryin.ai/v1",
      "responses": "https://open.cherryin.ai/v1",
      "anthropic": "https://open.cherryin.ai/v1"
    }
  },
  {
    "id": "yylx",
    "name": "鱼鱼连线",
    "fullName": "鱼鱼连线",
    "kind": "chat",
    "baseUrl": "https://app.yylx.io/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://app.yylx.io/keys",
    "models": [],
    "category": "relay",
    "website": "https://yylx.io",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://app.yylx.io/v1",
    "endpoints": {
      "chat": "https://app.yylx.io/v1",
      "anthropic": "https://app.yylx.io/v1"
    },
    "regions": [
      {
        "id": "auto",
        "name": "Auto",
        "kind": "chat",
        "baseUrl": "https://app.yylx.io/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://app.yylx.io/keys",
        "anthropicUrl": "https://app.yylx.io/v1",
        "endpoints": {
          "chat": "https://app.yylx.io/v1",
          "anthropic": "https://app.yylx.io/v1"
        }
      },
      {
        "id": "global",
        "name": "Global",
        "kind": "chat",
        "baseUrl": "https://global.yylx.io/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://app.yylx.io/keys",
        "anthropicUrl": "https://global.yylx.io/v1",
        "endpoints": {
          "chat": "https://global.yylx.io/v1",
          "anthropic": "https://global.yylx.io/v1"
        }
      },
      {
        "id": "cn",
        "name": "China Mainland",
        "kind": "chat",
        "baseUrl": "https://cn.yylx.io/v1",
        "npm": "@ai-sdk/openai-compatible",
        "models": [],
        "keysUrl": "https://app.yylx.io/keys",
        "anthropicUrl": "https://cn.yylx.io/v1",
        "endpoints": {
          "chat": "https://cn.yylx.io/v1",
          "anthropic": "https://cn.yylx.io/v1"
        }
      }
    ]
  },
  {
    "id": "aigocode",
    "name": "AIGoCode",
    "fullName": "AIGoCode",
    "kind": "chat",
    "baseUrl": "https://api.aigocode.dev/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://www.aigocode.net/dashboard/keys",
    "models": [],
    "category": "relay",
    "website": "https://www.aigocode.net/invite/MAGPIE?utm_source=magpie&utm_medium=app",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://api.aigocode.dev/v1",
    "endpoints": {
      "chat": "https://api.aigocode.dev/v1",
      "responses": "https://api.aigocode.dev/v1",
      "anthropic": "https://api.aigocode.dev/v1"
    }
  },
  {
    "id": "packyapi",
    "name": "PackyAPI",
    "fullName": "PackyAPI",
    "kind": "chat",
    "baseUrl": "https://cf.api.fan/v1",
    "npm": "@ai-sdk/openai-compatible",
    "keysUrl": "https://www.packyapi.ai/console/token",
    "models": [],
    "category": "relay",
    "website": "https://www.packyapi.net/register?aff=VU4a",
    "noKey": false,
    "noList": false,
    "anthropicUrl": "https://cf.api.fan/v1",
    "endpoints": {
      "chat": "https://cf.api.fan/v1",
      "responses": "https://cf.api.fan/v1",
      "anthropic": "https://cf.api.fan/v1"
    }
  },
  {
    "id": "ollama",
    "name": "Ollama",
    "fullName": "Ollama",
    "kind": "chat",
    "baseUrl": "http://localhost:11434/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://ollama.com",
    "note": "your local models",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:11434/v1",
    "endpoints": {
      "chat": "http://localhost:11434/v1",
      "anthropic": "http://localhost:11434/v1"
    }
  },
  {
    "id": "lmstudio",
    "name": "LM Studio",
    "fullName": "LM Studio",
    "kind": "chat",
    "baseUrl": "http://localhost:1234/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://lmstudio.ai",
    "note": "local server, port 1234 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "endpoints": {
      "chat": "http://localhost:1234/v1"
    }
  },
  {
    "id": "omlx",
    "name": "oMLX",
    "fullName": "oMLX",
    "kind": "chat",
    "baseUrl": "http://localhost:8000/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://omlx.ai",
    "note": "local server, port 8000 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:8000/v1",
    "endpoints": {
      "chat": "http://localhost:8000/v1",
      "responses": "http://localhost:8000/v1",
      "anthropic": "http://localhost:8000/v1"
    }
  },
  {
    "id": "gpustack",
    "name": "GPUStack",
    "fullName": "GPUStack",
    "kind": "chat",
    "baseUrl": "http://localhost/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://github.com/gpustack/gpustack",
    "note": "your own server and API key",
    "noKey": false,
    "noList": false,
    "endpoints": {
      "chat": "http://localhost/v1"
    }
  },
  {
    "id": "mlx-serve",
    "name": "MLX-Serve",
    "fullName": "MLX-Serve",
    "kind": "chat",
    "baseUrl": "http://localhost:11234/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://github.com/ddalcu/mlx-serve",
    "note": "local server, port 11234 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:11234/v1",
    "endpoints": {
      "chat": "http://localhost:11234/v1",
      "responses": "http://localhost:11234/v1",
      "anthropic": "http://localhost:11234/v1"
    }
  },
  {
    "id": "llamacpp",
    "name": "llama.cpp",
    "fullName": "llama.cpp",
    "kind": "chat",
    "baseUrl": "http://localhost:9931/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://github.com/ggml-org/llama.cpp",
    "note": "local server, port 9931 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:9931/v1",
    "endpoints": {
      "chat": "http://localhost:9931/v1",
      "anthropic": "http://localhost:9931/v1"
    }
  },
  {
    "id": "strata",
    "name": "Strata",
    "fullName": "Strata",
    "kind": "chat",
    "baseUrl": "http://localhost:8080/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://github.com/Niko1221/Strata",
    "note": "local server, port 8080 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:8080/v1",
    "endpoints": {
      "chat": "http://localhost:8080/v1",
      "responses": "http://localhost:8080/v1",
      "anthropic": "http://localhost:8080/v1"
    }
  },
  {
    "id": "magnitude",
    "name": "Magnitude",
    "fullName": "Magnitude",
    "kind": "chat",
    "baseUrl": "http://localhost:10100/inference/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "local",
    "website": "https://github.com/magnitudedev/magnitude",
    "note": "local server, port 10100 by default",
    "keyHint": "本地服务，API Key 可留空",
    "noKey": true,
    "noList": false,
    "anthropicUrl": "http://localhost:10100/inference/anthropic/v1",
    "endpoints": {
      "chat": "http://localhost:10100/inference/v1",
      "anthropic": "http://localhost:10100/inference/anthropic/v1"
    }
  },
  {
    "id": "remote-magpie",
    "name": "Remote magpie",
    "fullName": "Remote magpie",
    "kind": "chat",
    "baseUrl": "http://192.168.1.20:3425/openai/v1",
    "npm": "@ai-sdk/openai-compatible",
    "models": [],
    "category": "remote",
    "note": "another computer's magpie, shared on its network",
    "noKey": false,
    "noList": false,
    "endpointHint": "The address and API key the other computer's magpie shows in Settings › Network and sharing, under Share on local network. Its models and routing groups are listed here; each request goes on in the API the agent spoke.",
    "endpoints": {}
  },
  {
    "id": "gemini",
    "name": "Google Gemini (原生接口)",
    "kind": "gemini",
    "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
    "npm": "@ai-sdk/google",
    "models": [
      {
        "id": "gemini-3-pro-preview",
        "name": "Gemini 3 Pro",
        "limit": {
          "context": 1048576,
          "output": 65536
        }
      },
      {
        "id": "gemini-2.5-flash",
        "name": "Gemini 2.5 Flash",
        "limit": {
          "context": 1048576,
          "output": 65536
        }
      }
    ],
    "fullName": "Google Gemini Native generateContent",
    "category": "vendor",
    "endpoints": {
      "gemini": "https://generativelanguage.googleapis.com/v1beta"
    }
  }
] as ProviderPreset[]
