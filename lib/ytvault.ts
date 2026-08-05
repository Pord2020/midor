import { createHash } from 'crypto'
import { YoutubeTranscript } from 'youtube-transcript'

export interface SummarySection {
  heading: string
  content: string
}

export interface GlossaryEntry {
  term: string
  definition: string
}

export interface LearningClass {
  title: string
  speaker: string
  learning_objectives: string[]
  synthesis_3_sentences: string
  summary_sections: SummarySection[]
  key_concepts: string[]
  memorable_quotes: string[]
  mentioned_resources: string[]
  glossary: GlossaryEntry[]
  review_questions: string[]
  suggested_tags: string[]
  suggested_area: string
}

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/

export function derivePageId(url: string): string {
  const raw = url.trim()
  if (!raw) throw new Error('URL is empty')
  return createHash('sha1').update(raw).digest('hex').slice(0, 11)
}

export function parseVideoId(url: string): string {
  const raw = url.trim()
  if (!raw) throw new Error('URL is empty')

  const parsed = new URL(raw)
  const host = (parsed.hostname || '').toLowerCase().replace(/^www\./, '')

  if (host === 'youtu.be') {
    const path = parsed.pathname.replace(/^\//, '')
    if (VIDEO_ID_RE.test(path)) return path
    throw new Error('Invalid youtu.be URL: no 11-character video_id found')
  }

  if (!['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
    throw new Error('URL not recognized as YouTube. Use youtube.com, youtu.be, or music.youtube.com')
  }

  const path = parsed.pathname || ''
  if (path.startsWith('/shorts/')) {
    const vid = path.replace('/shorts/', '').split('/')[0]
    if (VIDEO_ID_RE.test(vid)) return vid
    throw new Error('Invalid Shorts URL')
  }

  if (path.startsWith('/live/')) {
    const vid = path.replace('/live/', '').split('/')[0]
    if (VIDEO_ID_RE.test(vid)) return vid
  }

  if (path === '/watch' || path === '/watch/') {
    const v = parsed.searchParams.get('v') || ''
    if (VIDEO_ID_RE.test(v)) return v
    throw new Error('Missing valid v= parameter in URL')
  }

  throw new Error('Could not extract video_id from this YouTube URL')
}

export async function fetchTranscriptText(videoId: string, languages: string[] = ['es', 'en']): Promise<string> {
  try {
    const transcript = await YoutubeTranscript.fetchTranscript(videoId, { lang: languages[0] })
    const lines = transcript.map((item: { text?: string }) => (item.text || '').trim()).filter(Boolean)
    const fullText = lines.join('\n').trim()
    if (!fullText) throw new Error('Transcript was empty')
    return fullText
  } catch (err) {
    throw new Error(`Failed to fetch transcript: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function buildPrompt(sourceUrl: string, transcript: string): string {
  return (
    "Convert this YouTube transcript into a study class.\n" +
    "Return only valid JSON according to the schema.\n" +
    "Write in clear Spanish.\n\n" +
    "Instructions for fields:\n" +
    "- speaker: presenter or channel name if mentioned in transcript. If not, leave empty.\n" +
    "- synthesis_3_sentences: summarize the ENTIRE video in exactly 3 direct, information-dense sentences.\n" +
    "- memorable_quotes: extract 2-4 relevant direct quotes from video. If no clear quotes, leave empty list.\n" +
    "- mentioned_resources: list books, tools, websites, or sources explicitly mentioned. If none, leave empty list.\n\n" +
    `URL: ${sourceUrl}\n\n` +
    "Transcript:\n" +
    `${transcript}`
  )
}

function buildPagePrompt(sourceUrl: string, title: string, content: string): string {
  return (
    "Convert this web content into a study and reminder note.\n" +
    "The content can be an article, X/Twitter thread, LinkedIn post, " +
    "GitHub repo or issue, documentation, blog, etc. " +
    "Adapt the note to the content type.\n" +
    "Return only valid JSON according to the schema.\n" +
    "Write in clear Spanish.\n" +
    "Don't invent information not in the content; if a section doesn't apply, leave the list empty.\n\n" +
    "Instructions for fields:\n" +
    "- title: descriptive title (can be based on page title).\n" +
    "- speaker: author, user, or source if identified in content. If not, leave empty.\n" +
    "- synthesis_3_sentences: summarize ALL content in exactly 3 direct, dense sentences.\n" +
    "- memorable_quotes: 2-4 relevant direct quotes from content. If none, leave empty list.\n" +
    "- mentioned_resources: books, tools, links, or explicitly cited sources. If none, leave empty list.\n" +
    "- learning_objectives, glossary, review_questions: include only if content is educational and justifies it; if not, leave lists empty.\n" +
    "- Ignore navigation menus, cookie banners, footers, and other UI elements not part of real content.\n\n" +
    `URL: ${sourceUrl}\n` +
    `Page title: ${title}\n\n` +
    "Content:\n" +
    `${content}`
  )
}

export async function buildLearningClass(
  apiKey: string,
  sourceUrl: string,
  transcript: string,
  generateFn: (prompt: string) => Promise<string>
): Promise<LearningClass> {
  const trimmed = transcript.slice(0, 100000)
  const prompt = buildPrompt(sourceUrl, trimmed)
  const responseText = await generateFn(prompt)
  const text = (responseText || '').trim()
  if (!text) throw new Error('AI returned empty response')
  return JSON.parse(text) as LearningClass
}

export async function buildLearningNote(
  apiKey: string,
  sourceUrl: string,
  title: string,
  content: string,
  generateFn: (prompt: string) => Promise<string>
): Promise<LearningClass> {
  const trimmed = content.slice(0, 100000)
  const prompt = buildPagePrompt(sourceUrl, title, trimmed)
  const responseText = await generateFn(prompt)
  const text = (responseText || '').trim()
  if (!text) throw new Error('AI returned empty response')
  return JSON.parse(text) as LearningClass
}
