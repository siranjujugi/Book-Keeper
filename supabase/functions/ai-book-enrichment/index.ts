import OpenAI from 'npm:openai@4.104.0';
import { isRecord, json, protectedEndpoint, RequestError } from '../_shared/protected-endpoint.ts';

function parseRequest(input: unknown) {
  if (!isRecord(input)) throw new RequestError(400, 'Send book details as a JSON object.');
  const fields = ['isbn', 'title', 'author', 'description', 'imageUrl'] as const;
  const details: Partial<Record<typeof fields[number], string>> = {};
  for (const field of fields) {
    const value = input[field];
    if (typeof value === 'string' && value.trim()) details[field] = value.trim().slice(0, 4000);
  }
  if (!Object.keys(details).length) throw new RequestError(400, 'Enter book details to enrich.');
  return details;
}

export const handler = protectedEndpoint('ai-book-enrichment', 32 * 1024, parseRequest,
  async (input) => {
    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) throw new RequestError(503, 'Book enrichment is not configured.');
    const openai = new OpenAI({ apiKey, timeout: 25000, maxRetries: 0 });

    const response = await openai.responses.create({
      model: 'gpt-4.1-mini',
      store: false,
      max_output_tokens: 2400,
      input: [
        {
          role: 'system',
          content: 'Extract and enrich personal-library book metadata. Return only fields supported by the schema.'
        },
        {
          role: 'user',
          content: JSON.stringify(input)
        }
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'book_enrichment',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              title: { type: ['string', 'null'] },
              subtitle: { type: ['string', 'null'] },
              authors: { type: 'array', items: { type: 'string' } },
              isbn_10: { type: ['string', 'null'] },
              isbn_13: { type: ['string', 'null'] },
              publisher: { type: ['string', 'null'] },
              published_year: { type: ['integer', 'null'] },
              language: { type: ['string', 'null'] },
              page_count: { type: ['integer', 'null'] },
              tags: { type: 'array', items: { type: 'string' } },
              confidence: { type: 'number' },
              review_notes: { type: 'array', items: { type: 'string' } }
            },
            required: ['title', 'subtitle', 'authors', 'isbn_10', 'isbn_13', 'publisher', 'published_year', 'language', 'page_count', 'tags', 'confidence', 'review_notes']
          }
        }
      }
    });

    if (response.status === 'incomplete' || !response.output_text?.trim()) {
      throw new RequestError(502, 'No complete enrichment result was returned. Try fewer details.');
    }
    return json({ result: response.output_text });
  }
);

Deno.serve(handler);
