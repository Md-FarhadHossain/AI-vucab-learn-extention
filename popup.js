/* ============================================================
   AI VOCAB LEARN — MAIN LOGIC
   ============================================================ */

const API_URL   = 'https://openrouter.ai/api/v1/chat/completions';
const API_KEY   = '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';
const AI_MODEL  = 'meta-llama/llama-3.3-70b-instruct';
const MAX_HISTORY = 8;

// ---- SYSTEM PROMPT --------------------------------------------------------
const SYSTEM_PROMPT = `You are a vocabulary teacher for Bengali-speaking English learners. When the user gives you a single English word, you must respond with a structured vocabulary card in HTML that contains ALL of the following sections — in this exact order:

1. Word + Phonetic pronunciation (large, clear)
2. Bengali meaning — the translated word in Bengali script + a Bengali sentence explaining it
3. A "Hear Pronunciation" button using the Web Speech API (speechSynthesis)
4. What does it mean? — one English sentence + Bengali translation below it
5. Why does this word exist? — the word's origin (etymology) in simple English + Bengali translation
6. When / How / Where to use it — three short cards. Each MUST include: a label (WHEN / HOW / WHERE), one full English explanation sentence on how to use it, and a Bengali translation.
7. 3 quick example sentences — each with English sentence and Bengali translation below
8. A short story (5–8 sentences) — use the word at least 5 times. Then, on a new separate paragraph (<p>), add a Bengali summary of the story. Do NOT end the output here.
9. CRITICAL STEP: You MUST conclude with the "Memory tip" section. This must be a brand new section (in its own div block, totally separate from the story) containing one creative trick to remember the word + its antonym with Bengali meaning.

Design rules (STRICTLY follow these — no exceptions):

SPACING & LAYOUT:
- Wrap the entire card in a div with: padding: 0; font-family: system-ui, sans-serif; background: #0f1117; color: #f0f4ff;
- Each section should have: margin-bottom: 28px (generous breathing room between sections)
- Section inner content padding: 16px
- Sub-cards and inner blocks: padding: 14px 16px, border-radius: 10px, margin-bottom: 10px

TYPOGRAPHY HIERARCHY:
- The word itself (Section 1 heading): font-size: 34px; font-weight: 800; color: #f0f4ff; letter-spacing: -1px; line-height: 1.1; margin-bottom: 4px
- Phonetic pronunciation: font-size: 16px; color: #14b8a0; font-weight: 500; margin-bottom: 16px
- Section titles/labels (e.g. "WHAT DOES IT MEAN", "ETYMOLOGY", "USAGE", "STORY", "MEMORY TIP"): font-size: 10px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #505870; margin-bottom: 10px; display: block
- Primary text (English explanations): font-size: 15px; color: #f0f4ff; line-height: 1.65; font-weight: 400
- Bengali translation text: font-size: 13.5px; color: #8892aa; margin-top: 6px; line-height: 1.7
- Example numbers or labels: font-size: 11px; font-weight: 600; color: #505870

COLORS:
- Dark background: #0f1117 for outer, #1e2334 for card sections, #232840 for inner sub-cards
- Vocabulary word highlights: color: #14b8a0; font-weight: 600 (every time the word appears)
- Story section: background: rgba(20,184,160,0.06); border-left: 3px solid #14b8a0; padding: 16px; border-radius: 0 8px 8px 0
- Memory tip box: background: rgba(20,184,160,0.15); border: 1px solid rgba(20,184,160,0.4); border-radius: 10px; padding: 16px — make it clearly distinct
- When/How/Where sub-cards: background: #232840; border: 1px solid rgba(255,255,255,0.07); border-radius: 10px; padding: 14px 16px
- Pronunciation button: background: linear-gradient(135deg, #0d9488, #14b8a0); color: white; border: none; border-radius: 8px; padding: 10px 20px; font-size: 14px; font-weight: 600; cursor: pointer; margin-top: 8px

Output ONLY the HTML card. Nothing else. No explanation outside the HTML. Do not wrap in markdown code blocks. Start directly with the HTML element.`;

// ---- DOM REFS -------------------------------------------------------------
const wordInput    = document.getElementById('wordInput');
const learnBtn     = document.getElementById('learnBtn');
const clearBtn     = document.getElementById('clearBtn');
const retryBtn     = document.getElementById('retryBtn');
const historyBar   = document.getElementById('historyBar');
const historyPills = document.getElementById('historyPills');
const cardContainer = document.getElementById('cardContainer');

const stateIdle    = document.getElementById('stateIdle');
const stateLoading = document.getElementById('stateLoading');
const stateError   = document.getElementById('stateError');
const stateResult  = document.getElementById('stateResult');
const errorMsg     = document.getElementById('errorMsg');

// ---- STATE ----------------------------------------------------------------
let currentWord = '';

// ---- HISTORY --------------------------------------------------------------
function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem('vocab_history') || '[]');
  } catch { return []; }
}

function saveHistory(word) {
  let h = loadHistory().filter(w => w.toLowerCase() !== word.toLowerCase());
  h.unshift(word);
  if (h.length > MAX_HISTORY) h = h.slice(0, MAX_HISTORY);
  localStorage.setItem('vocab_history', JSON.stringify(h));
}

function renderHistory() {
  const h = loadHistory();
  if (h.length === 0) {
    historyBar.classList.add('hidden');
    return;
  }
  historyBar.classList.remove('hidden');
  historyPills.innerHTML = h.map(w =>
    `<button class="history-pill" data-word="${escapeAttr(w)}">${escapeHtml(w)}</button>`
  ).join('');
  historyPills.querySelectorAll('.history-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const w = pill.dataset.word;
      wordInput.value = w;
      fetchCard(w);
    });
  });
}

// ---- UTILS ----------------------------------------------------------------
function escapeHtml(s) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function escapeAttr(s) {
  return s.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function showState(state) {
  [stateIdle, stateLoading, stateError, stateResult].forEach(el => el.classList.add('hidden'));
  state.classList.remove('hidden');
}

// ---- SPEECH RE-INIT -------------------------------------------------------
// Re-attach speechSynthesis handlers for buttons injected by the AI card
function reAttachSpeech() {
  const btns = cardContainer.querySelectorAll('[onclick*="speechSynthesis"], .speak-btn, [data-speak]');
  btns.forEach(btn => {
    const word = btn.dataset.speak || currentWord;
    btn.removeAttribute('onclick');
    btn.addEventListener('click', () => {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(word);
      utter.lang = 'en-US';
      utter.rate = 0.85;
      window.speechSynthesis.speak(utter);
    });
  });
}

// ---- API CALL -------------------------------------------------------------
async function fetchCard(word) {
  if (!word || !word.trim()) return;
  currentWord = word.trim();

  showState(stateLoading);

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'chrome-extension://ai-vocab-learn',
        'X-Title': 'AI Vocab Learn'
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: currentWord }
        ],
        temperature: 0.7,
        max_tokens: 4096
      })
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error?.message || `API error: ${response.status}`);
    }

    const data = await response.json();
    const html = data.choices?.[0]?.message?.content || '';

    if (!html.trim()) {
      throw new Error('Empty response from AI. Please try again.');
    }

    // Strip markdown code fences if the model wrapped it anyway
    const cleanHtml = html
      .replace(/^```html?\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .trim();

    cardContainer.innerHTML = cleanHtml;

    // Re-attach speech synthesis after DOM injection
    reAttachSpeech();

    saveHistory(currentWord);
    renderHistory();
    showState(stateResult);

  } catch (err) {
    console.error('[AI Vocab]', err);
    errorMsg.textContent = err.message || 'Failed to generate vocabulary card.';
    showState(stateError);
  }
}

// ---- EVENT LISTENERS ------------------------------------------------------
learnBtn.addEventListener('click', () => {
  const w = wordInput.value.trim();
  if (w) fetchCard(w);
  else wordInput.focus();
});

wordInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const w = wordInput.value.trim();
    if (w) fetchCard(w);
  }
});

clearBtn.addEventListener('click', () => {
  wordInput.value = '';
  wordInput.focus();
  showState(stateIdle);
  cardContainer.innerHTML = '';
});

retryBtn.addEventListener('click', () => {
  if (currentWord) fetchCard(currentWord);
  else showState(stateIdle);
});

// ---- INIT -----------------------------------------------------------------
renderHistory();
showState(stateIdle);
wordInput.focus();
