import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties
} from 'n8n-workflow'

/**
 * Credential type for the ShortGenius n8n nodes.
 *
 * Stores a ShortGenius API key generated at
 * https://shortgenius.com/developers/keys. The key (starts with `sg-`) is sent
 * on every request as `Authorization: Bearer <key>`.
 *
 * ShortGenius is single-user — the API key alone authenticates, so there is no
 * organization concept. The credential test hits GET /credits, which 200s for a
 * valid key and 401s for a bad one.
 */
export class ShortGeniusApi implements ICredentialType {
  name = 'shortGeniusApi'
  displayName = 'ShortGenius API'
  documentationUrl = 'https://shortgenius.com/developers'

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      description: 'Generate one at ShortGenius → Developers → API keys. Starts with sg-.'
    },
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://api.shortgenius.com/v1',
      description: 'Override only if you are pointing at a non-production deployment.'
    }
  ]

  // Sends the key as `Authorization: Bearer <key>` on credential-test and any
  // declarative request that uses this credential.
  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.apiKey}}'
      }
    }
  }

  // Powers the "Test" button: a lightweight GET /credits that 200s for a valid
  // key and 401s for a bad one.
  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl}}',
      url: '/credits'
    }
  }
}
