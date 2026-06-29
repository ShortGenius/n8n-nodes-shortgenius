import { ShortGenius as ShortGeniusClient, constructWebhookEvent, WebhookSignatureError } from '../../src/vendor'
import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData
} from 'n8n-workflow'
import { NodeOperationError } from 'n8n-workflow'

/**
 * Webhook trigger node for ShortGenius lifecycle events.
 *
 * On activate, registers a webhook endpoint at api.shortgenius.com pointing at
 * the n8n production webhook URL. The endpoint secret (whsec_...) returned ONCE
 * by ShortGenius is stored in node static data so signature verification works
 * across restarts.
 *
 * On deactivate, deletes the registered endpoint so we don't leak orphan
 * webhook subscriptions on the ShortGenius side.
 *
 * ShortGenius is single-user — no organization parameter is involved.
 */
export class ShortGeniusTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'ShortGenius Trigger',
    name: 'shortGeniusTrigger',
    icon: 'file:ShortGeniusTrigger.svg',
    group: ['trigger'],
    version: 1,
    description: 'Triggers when a ShortGenius lifecycle event fires',
    defaults: { name: 'ShortGenius Trigger' },
    inputs: [] as INodeTypeDescription['inputs'],
    outputs: ['main'] as INodeTypeDescription['outputs'],
    credentials: [{ name: 'shortGeniusApi', required: true }],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'webhook'
      }
    ],
    properties: [
      {
        displayName: 'Events',
        name: 'events',
        type: 'multiOptions',
        default: ['video.completed'],
        options: [
          { name: 'Video Created', value: 'video.created' },
          { name: 'Video Completed', value: 'video.completed' },
          { name: 'Video Published', value: 'video.published' },
          { name: 'Series Created', value: 'series.created' },
          { name: 'Image Completed', value: 'image.completed' },
          { name: 'Audio Completed', value: 'audio.completed' },
          { name: 'All Events', value: '*' }
        ],
        required: true
      }
    ]
  }

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node')
        if (typeof data.endpointId !== 'string') {
          return false
        }
        // Confirm the endpoint still exists on the ShortGenius side — if it was
        // deleted from the dashboard, clear local state and return false so n8n
        // re-runs create() instead of staying silently dead.
        const credentials = await this.getCredentials('shortGeniusApi')
        const client = new ShortGeniusClient({
          apiKey: credentials.apiKey as string,
          baseUrl: (credentials.baseUrl as string) || undefined
        })
        const endpoints = await client.webhooks.listEndpoints()
        const exists = endpoints.some(e => e.id === data.endpointId)
        if (!exists) {
          delete data.endpointId
          delete data.endpointSecret
        }
        return exists
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const credentials = await this.getCredentials('shortGeniusApi')
        const events = this.getNodeParameter('events') as string[]
        const url = this.getNodeWebhookUrl('default')
        if (!url) {
          throw new NodeOperationError(this.getNode(), 'n8n did not provide a webhook URL.')
        }
        const client = new ShortGeniusClient({
          apiKey: credentials.apiKey as string,
          baseUrl: (credentials.baseUrl as string) || undefined
        })
        const res = await client.webhooks.createEndpoint({
          url,
          events,
          description: 'n8n trigger'
        })
        const data = this.getWorkflowStaticData('node')
        data.endpointId = res.id
        data.endpointSecret = res.secret
        return true
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node')
        if (typeof data.endpointId !== 'string') {
          return true
        }
        const credentials = await this.getCredentials('shortGeniusApi')
        const client = new ShortGeniusClient({
          apiKey: credentials.apiKey as string,
          baseUrl: (credentials.baseUrl as string) || undefined
        })
        try {
          await client.webhooks.deleteEndpoint(data.endpointId)
        } catch {
          // Best-effort cleanup; ShortGenius might have already removed it.
        }
        delete data.endpointId
        delete data.endpointSecret
        return true
      }
    }
  }

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const req = this.getRequestObject()
    const res = this.getResponseObject()
    // Node.js lower-cases all incoming HTTP header names, so the signature
    // header ShortGenius sends ('ShortGenius-Signature') arrives lower-cased.
    const signature = req.headers['shortgenius-signature'] as string | undefined
    const data = this.getWorkflowStaticData('node')
    const secret = data.endpointSecret as string | undefined

    // Failure statuses must be written to the response object directly —
    // returning `webhookResponse` sends it as the response BODY with the
    // default 200 status, and ShortGenius treats any 2xx as delivered (no
    // retry).
    if (!signature || !secret) {
      // Missing secret usually means the workflow was activated without the
      // create() hook completing — 400 makes ShortGenius retry until the
      // secret is in place.
      res.status(400).json({ error: 'missing_signature_or_secret' })
      return { noWebhookResponse: true }
    }

    // Verify against the exact wire bytes ShortGenius signed. n8n exposes them
    // as req.rawBody; re-serializing the parsed body is only a fallback — it
    // matches today's payloads but is not byte-stable in general.
    if (!req.rawBody) {
      await req.readRawBody?.()
    }
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(this.getBodyData())
    try {
      const event = await constructWebhookEvent(rawBody, signature, secret)
      // Emit only the inner delivery payload so downstream nodes get the
      // resource object directly (Video / Series / Image / Audio data).
      return { workflowData: [[{ json: event.data as unknown as IDataObject }]] }
    } catch (err) {
      if (err instanceof WebhookSignatureError) {
        // 401 tells ShortGenius the signature failed; it will retry with
        // backoff, but signature failures usually mean a config issue and
        // should be loud.
        res.status(401).json({ error: err.code, detail: err.message })
        return { noWebhookResponse: true }
      }
      throw err
    }
  }
}
