import OpenAI from 'npm:openai@4.104.0';
import { isRecord, json, protectedEndpoint, RequestError } from '../_shared/protected-endpoint.ts';

function text(value: unknown, max = 256) {
  return typeof value === 'string' ? value.trim().slice(0, max) || null : null;
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function names(values: unknown) {
  return Array.isArray(values) ? values.slice(0, 20).map((value) => text(value, 120)).filter(Boolean) : [];
}

function compactBook(book: Record<string, unknown>) {
  return {
    title: text(book.title, 512),
    subtitle: text(book.subtitle),
    authors: names(book.authors),
    status: text(book.status, 32),
    language: text(book.language, 32),
    publisher: text(book.publisher),
    published_year: number(book.published_year),
    page_count: number(book.page_count),
    location_label: text(book.location_label),
    tags: names(book.tags),
    rating: number(book.rating),
    isbn_13: text(book.isbn_13, 32)
  };
}

function parseRequest(input: unknown) {
  const question = isRecord(input) && typeof input.question === 'string' ? input.question.trim() : '';
  if (!isRecord(input) || !question || question.length > 4000) {
    throw new RequestError(400, 'Enter a question between 1 and 4,000 characters.');
  }

  const books = (Array.isArray(input.books) ? input.books : [])
    .slice(0, 500).filter(isRecord).map(compactBook).filter((book) => book.title);
  const history = (Array.isArray(input.history) ? input.history : [])
    .slice(-10).filter(isRecord)
    .map(({ role, content }) => ({ role, content: text(content, 2000) }))
    .filter((item) => (item.role === 'user' || item.role === 'assistant') && item.content);
  return { question, books, history };
}

export const handler = protectedEndpoint('library-assistant', 512 * 1024, parseRequest,
  async ({ question, books, history }) => {
    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) {
      throw new RequestError(503, 'The assistant is not configured.');
    }

    const openai = new OpenAI({ apiKey, timeout: 25000, maxRetries: 0 });
    const response = await openai.responses.create({
      model: 'gpt-4.1-mini',
      store: false,
      max_output_tokens: 1400,
      instructions: [
        'You are a personal library assistant.',
        'Answer only from the provided library JSON.',
        'Use recent conversation turns to resolve follow-up references such as "those", "them", or "the second one".',
        'If the question cannot be answered from the provided data, say what field or detail is missing.',
        'Be concise and include book titles when making recommendations or reporting counts.'
      ].join(' '),
      input: [
        {
          role: 'user',
          content: JSON.stringify({
            question,
            recent_conversation: history,
            library_size: books.length,
            books
          })
        }
      ]
    });

    if (!response.output_text?.trim()) throw new RequestError(502, 'No answer was returned. Try again.');
    return json({ answer: response.output_text });
  }
);

Deno.serve(handler);
