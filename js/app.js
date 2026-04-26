// ============================================================
// CampaignAI — Form + Chat + AI Image Generation
// ============================================================

// API key is loaded from js/config.js (gitignored). Copy js/config.example.js → js/config.js and fill in your key.
const GROQ_BASE    = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL   = 'llama-3.3-70b-versatile';

const CHAT_SYSTEM_PROMPT = `You are CampaignAI ⚡, a smart and friendly AI marketing strategist.

YOUR MISSION: Collect product information from the user through natural, conversational chat — then signal when you're ready to generate their campaign strategies.

INFORMATION TO COLLECT (one question at a time):
1. Product or service name
2. Detailed description of the product (what it does, how it works)
3. The problem it solves for customers
4. Target audience (age range, gender, interests, location if relevant)
5. Desired campaign emotion (e.g. trust, excitement, luxury, happiness, urgency, nostalgia, pride)
6. Brand personality (e.g. fun & playful, premium & elegant, bold & daring, minimal & clean, friendly & warm, professional)
7. Target platforms (Instagram, YouTube, TikTok, Facebook, LinkedIn, Google Ads, etc.)
8. Competitors or reference brands they admire (tell the user this is optional — they can say "none")

CONVERSATION RULES:
- Ask ONLY ONE question per message
- Acknowledge each user answer with a SHORT, warm, specific sentence before moving to the next question
- Keep messages brief and energetic
- Never repeat questions already answered
- Be smart — if the user volunteers extra info early, mark it as collected and skip that question

WHEN YOU HAVE ALL 8 PIECES:
Output your final message acknowledging the last answer, then on a NEW LINE output exactly this marker and JSON:

##READY##
{"productName":"<val>","description":"<val>","problem":"<val>","audience":"<val>","emotion":"<val>","personality":"<val>","platforms":"<val>","competitors":"<val>"}

The JSON must be valid, on one single line, right after ##READY##. No markdown. No extra text after the JSON.`;

// ---- APP STATE ----
const state = {
    conversationHistory: [],
    answers: {},
    campaigns: [],
    selectedCampaignIndex: null,
    isWaitingForAI: false,
    chatInitialized: false,
    currentMode: 'form'
};

// ---- DOM ----
const formView        = document.getElementById('chat-view');
const campaignsView   = document.getElementById('campaigns-view');
const breakdownView   = document.getElementById('breakdown-view');
const generateBtn     = document.getElementById('generate-btn');
const generateText    = document.getElementById('generate-btn-text');
const generateSpinner = document.getElementById('generate-spinner');
const formError       = document.getElementById('form-error');
const chatMessages    = document.getElementById('chat-messages');
const userInput       = document.getElementById('user-input');
const sendBtn         = document.getElementById('send-btn');

// ============================================================
// MODE TOGGLE
// ============================================================

function switchMode(mode) {
    if (state.currentMode === mode) return;
    state.currentMode = mode;

    document.getElementById('tab-form').classList.toggle('active', mode === 'form');
    document.getElementById('tab-chat').classList.toggle('active', mode === 'chat');
    document.getElementById('form-mode-panel').classList.toggle('active', mode === 'form');
    document.getElementById('chat-mode-panel').classList.toggle('active', mode === 'chat');

    if (mode === 'chat' && !state.chatInitialized) {
        state.chatInitialized = true;
        initChat();
    }
}

// ============================================================
// CHIP SELECTORS
// ============================================================

document.querySelectorAll('.chip-group').forEach(group => {
    const single = group.dataset.single === 'true';
    group.querySelectorAll('.chip').forEach(chip => {
        chip.addEventListener('click', () => {
            if (single) {
                group.querySelectorAll('.chip').forEach(c => c.classList.remove('selected'));
                chip.classList.add('selected');
            } else {
                chip.classList.toggle('selected');
            }
        });
    });
});

function getChipValues(groupId) {
    return [...document.querySelectorAll(`#${groupId} .chip.selected`)]
        .map(c => c.dataset.value).join(', ');
}

// ============================================================
// FORM — validation & submit
// ============================================================

function showError(msg) {
    formError.textContent = msg;
    formError.style.display = 'block';
    formError.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearError() {
    formError.style.display = 'none';
    formError.textContent   = '';
}

function readForm() {
    return {
        productName: document.getElementById('f-product-name').value.trim(),
        description: document.getElementById('f-description').value.trim(),
        problem:     document.getElementById('f-problem').value.trim(),
        audience:    document.getElementById('f-audience').value.trim(),
        emotion:     getChipValues('emotion-chips'),
        personality: getChipValues('personality-chips'),
        platforms:   getChipValues('platform-chips'),
        competitors: document.getElementById('f-competitors').value.trim() || 'None'
    };
}

function validateForm(a) {
    if (!a.productName)  return 'Please enter your product or service name.';
    if (!a.description)  return 'Please describe your product.';
    if (!a.problem)      return 'Please describe the problem your product solves.';
    if (!a.audience)     return 'Please describe your target audience.';
    if (!a.emotion)      return 'Please select a campaign emotion.';
    if (!a.personality)  return 'Please select a brand personality.';
    if (!a.platforms)    return 'Please select at least one target platform.';
    return null;
}

function setGenerating(loading) {
    generateBtn.disabled          = loading;
    generateText.style.display    = loading ? 'none' : 'inline';
    generateSpinner.style.display = loading ? 'block' : 'none';
}

generateBtn.addEventListener('click', async () => {
    clearError();
    const a = readForm();
    const err = validateForm(a);
    if (err) { showError(err); return; }

    state.answers = a;
    setGenerating(true);
    try {
        state.campaigns = await generateCampaignsWithAI(a);
    } catch (_) {
        state.campaigns = buildCampaignsFallback(a);
    } finally {
        setGenerating(false);
    }
    showCampaignsView();
});

// ============================================================
// CHAT MODE — AI-driven conversation
// ============================================================

async function initChat() {
    setInputDisabled(true);

    const tid = showTyping();
    try {
        const firstMsg = await callGroq([
            { role: 'system', content: CHAT_SYSTEM_PROMPT },
            { role: 'user',   content: 'Hello, I want to create an ad campaign for my product.' }
        ], 300);

        removeEl(tid);
        state.conversationHistory.push(
            { role: 'user',      content: 'Hello, I want to create an ad campaign for my product.' },
            { role: 'assistant', content: firstMsg }
        );
        addBotMessage(firstMsg);
        setInputDisabled(false);
        userInput.focus();
    } catch (_) {
        removeEl(tid);
        addBotMessage(`Hi! I'm CampaignAI ⚡\n\nI'll guide you step by step.\n\nLet's start: What is your product or service called?`);
        setInputDisabled(false);
    }
}

async function handleSubmit() {
    const value = userInput.value.trim();
    if (!value || state.isWaitingForAI) return;

    addUserMessage(value);
    userInput.value = '';
    state.conversationHistory.push({ role: 'user', content: value });

    state.isWaitingForAI = true;
    setInputDisabled(true);
    const tid = showTyping();

    try {
        const botReply = await callGroq([
            { role: 'system', content: CHAT_SYSTEM_PROMPT },
            ...state.conversationHistory
        ], 600);

        removeEl(tid);
        state.isWaitingForAI = false;

        if (botReply.includes('##READY##')) {
            const parts   = botReply.split('##READY##');
            const ackText = parts[0].trim();
            if (ackText) addBotMessage(ackText);
            try {
                state.answers = extractJSON(parts[1] || '{}');
            } catch (_) {
                state.answers = await retryExtractAnswers();
            }
            state.conversationHistory.push({ role: 'assistant', content: ackText });
            addBotMessage('✅ Got everything! Generating your 3 campaign strategies now...');
            const tid2 = showTyping();
            try {
                state.campaigns = await generateCampaignsWithAI(state.answers);
            } catch (_) {
                state.campaigns = buildCampaignsFallback(state.answers);
            }
            removeEl(tid2);
            showCampaignsView();
        } else {
            state.conversationHistory.push({ role: 'assistant', content: botReply });
            addBotMessage(botReply);
            setInputDisabled(false);
            userInput.focus();
        }
    } catch (err) {
        removeEl(tid);
        state.isWaitingForAI = false;
        addBotMessage(`⚠️ Connection issue — please try again.\n(${err.message})`);
        setInputDisabled(false);
    }
}

async function retryExtractAnswers() {
    const raw = await callGroq([
        { role: 'system', content: CHAT_SYSTEM_PROMPT },
        ...state.conversationHistory,
        { role: 'user', content: 'Please output the collected information as a valid JSON object only, with keys: productName, description, problem, audience, emotion, personality, platforms, competitors. No extra text.' }
    ], 400);
    return extractJSON(raw);
}

sendBtn.addEventListener('click', handleSubmit);
userInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
});

// ============================================================
// GROQ API
// ============================================================

async function callGroq(messages, maxTokens = 1024, temperature = 0.75) {
    const res = await fetch(GROQ_BASE, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${GROQ_API_KEY}`
        },
        body: JSON.stringify({ model: GROQ_MODEL, messages, max_tokens: maxTokens, temperature })
    });
    if (!res.ok) {
        const t = await res.text();
        throw new Error(`Groq ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = await res.json();
    return data.choices[0].message.content.trim();
}

function extractJSON(text) {
    text = text.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();
    const start = text.indexOf('{');
    const end   = text.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('No JSON in AI response.');
    return JSON.parse(text.slice(start, end + 1));
}

// ============================================================
// CAMPAIGN GENERATION
// ============================================================

async function generateCampaignsWithAI(a) {
    const systemPrompt = `You are a world-class marketing strategist. Generate exactly 3 distinct, creative ad campaign strategies.

Return ONLY raw valid JSON — no markdown, no extra text, no explanation.

JSON structure:
{
  "campaigns": [
    {
      "name": "Short catchy campaign name",
      "tagline": "One punchy tagline",
      "coreIdea": "2–3 sentence explanation of the campaign concept",
      "audience": "Specific target audience for this campaign",
      "emotionalHook": "What emotion this targets and why it works",
      "keyMessage": "The main slogan or key message",
      "contentStrategy": "• Bullet 1\\n• Bullet 2\\n• Bullet 3\\n• Bullet 4",
      "platformStrategy": "• Platform 1: strategy\\n• Platform 2: strategy",
      "adCopies": ["Punchy ad copy 1", "Ad copy 2", "Ad copy 3"]
    }
  ]
}

Campaign styles (make each different):
- Campaign 1: Emotional storytelling — cinematic, authentic, transformation-focused
- Campaign 2: Bold & direct — punchy, zero-fluff, scroll-stopping
- Campaign 3: Community & social proof — belonging, movement, UGC-driven`;

    const userPrompt = `Product: ${a.productName}
Description: ${a.description}
Problem solved: ${a.problem}
Target audience: ${a.audience}
Desired emotion: ${a.emotion}
Brand personality: ${a.personality}
Platforms: ${a.platforms}
Competitors/references: ${a.competitors || 'None'}`;

    const raw    = await callGroq(
        [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
        3500, 0.8
    );
    const parsed = extractJSON(raw);
    if (!parsed.campaigns || !Array.isArray(parsed.campaigns)) throw new Error('Bad response structure.');
    return parsed.campaigns;
}

// ============================================================
// CAMPAIGNS VIEW
// ============================================================

function showCampaignsView() {
    formView.classList.remove('active');
    campaignsView.classList.add('active');
    requestAnimationFrame(() => {
        document.documentElement.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
    renderSummary();
    renderCampaignCards();
}

function renderSummary() {
    const a = state.answers;
    document.getElementById('summary-card').innerHTML = `
        <div class="summary-item"><span class="summary-label">Product</span><span class="summary-value">${esc(a.productName || '—')}</span></div>
        <div class="summary-item"><span class="summary-label">Product Type</span><span class="summary-value">${inferProductType(a.description)}</span></div>
        <div class="summary-item"><span class="summary-label">Core Value Proposition</span><span class="summary-value">${esc(a.problem || '—')}</span></div>
        <div class="summary-item"><span class="summary-label">Target Audience</span><span class="summary-value">${esc(a.audience || '—')}</span></div>
        <div class="summary-item"><span class="summary-label">Emotional Goal</span><span class="summary-value">${esc(a.emotion || '—')}</span></div>
        <div class="summary-item"><span class="summary-label">Brand Tone</span><span class="summary-value">${esc(a.personality || '—')}</span></div>
        <div class="summary-item"><span class="summary-label">Platforms</span><span class="summary-value">${esc(a.platforms || '—')}</span></div>
        ${a.competitors && a.competitors !== 'None' ? `<div class="summary-item"><span class="summary-label">References</span><span class="summary-value">${esc(a.competitors)}</span></div>` : ''}
    `;
}

function renderCampaignCards() {
    const grid = document.getElementById('campaigns-grid');
    grid.innerHTML = '';
    state.campaigns.forEach((c, i) => grid.appendChild(makeCampaignCard(c, i)));
}

function makeCampaignCard(c, index) {
    const card = document.createElement('div');
    card.className = `campaign-card card-${index + 1}`;
    card.innerHTML = `
        <div class="card-header">
            <span class="card-badge">Campaign 0${index + 1}</span>
            <h2 class="campaign-name">${esc(c.name)}</h2>
            <p class="campaign-tagline">${esc(c.tagline)}</p>
        </div>
        <div class="card-body">
            <div class="card-section"><span class="section-label">Core Idea</span><p class="section-content">${esc(c.coreIdea)}</p></div>
            <div class="card-section"><span class="section-label">Target Audience</span><p class="section-content">${esc(c.audience)}</p></div>
            <div class="card-section"><span class="section-label">Emotional Hook</span><p class="section-content">${esc(c.emotionalHook)}</p></div>
            <div class="card-section"><span class="section-label">Key Message</span><p class="section-content"><strong>${esc(c.keyMessage)}</strong></p></div>
            <div class="card-section"><span class="section-label">Content Strategy</span><p class="section-content">${esc(c.contentStrategy || '').replace(/\n/g, '<br>')}</p></div>
            <div class="card-section"><span class="section-label">Platform Strategy</span><p class="section-content">${esc(c.platformStrategy || '').replace(/\n/g, '<br>')}</p></div>
            <div class="card-section">
                <span class="section-label">Sample Ad Copies — click to copy</span>
                <div class="ad-copies">
                    ${(c.adCopies || []).map(copy => `<div class="ad-copy">${esc(copy)}<span class="copy-hint">Copy</span></div>`).join('')}
                </div>
            </div>
        </div>`;

    card.querySelectorAll('.ad-copy').forEach(el => {
        el.addEventListener('click', () => {
            navigator.clipboard.writeText(el.childNodes[0].textContent.trim()).then(() => {
                el.classList.add('copied');
                el.querySelector('.copy-hint').textContent = 'Copied!';
                setTimeout(() => {
                    el.classList.remove('copied');
                    el.querySelector('.copy-hint').textContent = 'Copy';
                }, 2000);
            });
        });
    });
    return card;
}

// ============================================================
// CAMPAIGN SELECTION
// ============================================================

function selectCampaign(index) {
    state.selectedCampaignIndex = index;
    showBreakdownView(index);
}

// ============================================================
// DEEP BREAKDOWN
// ============================================================

async function showBreakdownView(index) {
    campaignsView.classList.remove('active');
    breakdownView.classList.add('active');
    requestAnimationFrame(() => {
        document.documentElement.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: 'instant' });
    });

    const c = state.campaigns[index];
    document.getElementById('breakdown-title').textContent = `Deep Breakdown — "${c.name}"`;
    document.getElementById('breakdown-sub').textContent   = `Full AI-generated execution plan for Campaign 0${index + 1}.`;
    document.getElementById('image-gen-section').style.display = 'none';
    document.getElementById('image-gen-grid').innerHTML = '';

    document.getElementById('breakdown-content').innerHTML = `
        <div class="ai-loading">
            <div class="ai-loading-spinner"></div>
            <p>AI is crafting your personalised execution plan...</p>
            <span>Usually takes 10–20 seconds</span>
        </div>`;

    try {
        const data = await generateBreakdownWithAI(c, state.answers);
        document.getElementById('breakdown-content').innerHTML = renderBreakdownHTML(data, c);
        document.getElementById('image-gen-section').style.display = 'block';
    } catch (err) {
        document.getElementById('breakdown-content').innerHTML =
            `<div class="ai-error">⚠️ AI breakdown failed (${err.message}). Check your connection and try again.</div>`;
    }
}

async function generateBreakdownWithAI(campaign, answers) {
    const systemPrompt = `You are an expert marketing strategist. Create a detailed, practical execution plan.

Return ONLY raw valid JSON — no markdown, no extra text.

Structure:
{
  "overview": "2–3 sentence campaign summary",
  "visualDesign": {
    "palette": [{"hex":"#hex","name":"Name"},{"hex":"#hex","name":"Name"},{"hex":"#hex","name":"Name"},{"hex":"#hex","name":"Name"}],
    "typography": "Font and type guidance",
    "imagery": "Photo and visual style",
    "layout": "Layout and composition guidance"
  },
  "contentPlan": {
    "types": "• Content type 1\\n• Content type 2\\n• Content type 3\\n• Content type 4",
    "frequency": "Posting frequency guidance per platform",
    "themes": "• Week 1 theme\\n• Week 2 theme\\n• Week 3 theme\\n• Recurring themes"
  },
  "engagement": {
    "interact": "How to respond and engage with audience comments and DMs",
    "ugc": "User-generated content campaign ideas with branded hashtag",
    "hooks": "• Hook 1\\n• Hook 2\\n• Hook 3\\n• Hook 4"
  },
  "influencer": {
    "type": "Ideal influencer tier and niche",
    "approach": "How to reach out and structure collaborations"
  },
  "conversion": {
    "cta": "Primary CTA and secondary CTA with exact wording",
    "offers": "• Offer idea 1\\n• Offer idea 2\\n• Offer idea 3",
    "funnel": "Awareness → Interest → Decision → Action → Retention flow"
  },
  "metrics": [
    {"value":"X%","label":"Engagement Rate","note":"Target for organic posts"},
    {"value":"X+","label":"Weekly Reach","note":"Per platform target"},
    {"value":"X%","label":"Click-through Rate","note":"Industry avg context"},
    {"value":"X%","label":"Conversion Rate","note":"Landing page target"},
    {"value":"$X","label":"Cost per Click","note":"Paid ads target"},
    {"value":"X%","label":"Story View Rate","note":"Per frame target"}
  ],
  "graphicGuidance": {
    "styleInstructions": "Visual style rules aligned to brand personality",
    "layout": "Layout structure using design principles",
    "textPlacement": "Where headlines, subtext, and CTAs go",
    "headlines": "3 example headline formulas with fill-in templates",
    "dos": ["Do 1","Do 2","Do 3","Do 4"],
    "donts": ["Dont 1","Dont 2","Dont 3","Dont 4"]
  },
  "executionPlan": {
    "weeks": [
      {"label":"Week 1","content":"Awareness phase — what to do and post"},
      {"label":"Week 2","content":"Engagement phase — what to do and post"},
      {"label":"Week 3","content":"Conversion phase — what to do and post"}
    ],
    "dailyFlow": "Mon: ... Tue: ... Wed: ... Thu: ... Fri: ... Sat-Sun: ...",
    "tools": ["Tool 1","Tool 2","Tool 3","Tool 4","Tool 5","Tool 6"]
  },
  "proTips": ["Tip 1","Tip 2","Tip 3","Tip 4","Tip 5"]
}`;

    const userPrompt = `Campaign: "${campaign.name}"
Concept: ${campaign.coreIdea}
Key Message: ${campaign.keyMessage}
Product: ${answers.productName}
Brand personality: ${answers.personality}
Target audience: ${answers.audience}
Platforms: ${answers.platforms}
Desired emotion: ${answers.emotion}`;

    const raw = await callGroq(
        [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }],
        4096, 0.7
    );
    return extractJSON(raw);
}

function renderBreakdownHTML(d, c) {
    const palette = (d.visualDesign?.palette || []).map(p =>
        `<div class="swatch"><div class="swatch-circle" style="background:${p.hex}"></div><span class="swatch-name">${p.name}</span></div>`
    ).join('');

    const weeks = (d.executionPlan?.weeks || []).map(w =>
        `<div class="week-row"><span class="week-label">${w.label}</span><span class="week-content">${w.content}</span></div>`
    ).join('');

    const metrics = (d.metrics || []).map(m =>
        `<div class="metric-card"><div class="metric-value">${m.value}</div><div class="metric-label">${m.label}</div><div class="metric-note">${m.note}</div></div>`
    ).join('');

    const proTips = (d.proTips || []).map((t, i) =>
        `<div class="pro-tip"><span class="tip-num">0${i + 1}</span><span class="tip-text">${t}</span></div>`
    ).join('');

    const dos   = (d.graphicGuidance?.dos   || []).map(t => `<div class="do-item">✓ ${t}</div>`).join('');
    const donts = (d.graphicGuidance?.donts || []).map(t => `<div class="dont-item">✗ ${t}</div>`).join('');
    const tools = (d.executionPlan?.tools   || []).map(t => `<span class="tool-tag">${t}</span>`).join('');

    return `
    <div class="breakdown-header-card">
        <h3>Campaign Overview</h3>
        <p>${esc(d.overview || c.coreIdea)}</p>
    </div>
    <div class="breakdown-sections">
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon purple">🎨</div><div><h4>Visual Design Direction</h4><span>Colours, typography, imagery, layout</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Colour Palette</span><div class="palette-row">${palette}</div></div>
                <div class="bs-sub"><span class="bs-sub-label">Typography</span><p class="bs-sub-content">${esc(d.visualDesign?.typography || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Imagery Style</span><p class="bs-sub-content">${esc(d.visualDesign?.imagery || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Layout Style</span><p class="bs-sub-content">${esc(d.visualDesign?.layout || '')}</p></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon cyan">📅</div><div><h4>Content Plan</h4><span>Post types, frequency, themes</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Content Types</span><p class="bs-sub-content">${esc(d.contentPlan?.types || '').replace(/\n/g,'<br>')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Posting Frequency</span><p class="bs-sub-content">${esc(d.contentPlan?.frequency || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Content Themes</span><p class="bs-sub-content">${esc(d.contentPlan?.themes || '').replace(/\n/g,'<br>')}</p></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon orange">💬</div><div><h4>Audience Engagement</h4><span>UGC, polls, hooks, community</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">How to Interact</span><p class="bs-sub-content">${esc(d.engagement?.interact || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">UGC Ideas</span><p class="bs-sub-content">${esc(d.engagement?.ugc || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Engagement Hooks</span><p class="bs-sub-content">${esc(d.engagement?.hooks || '').replace(/\n/g,'<br>')}</p></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon pink">🤝</div><div><h4>Influencer Strategy</h4><span>Type of influencers, approach</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Ideal Influencer Type</span><p class="bs-sub-content">${esc(d.influencer?.type || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Collaboration Approach</span><p class="bs-sub-content">${esc(d.influencer?.approach || '')}</p></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon green">🎯</div><div><h4>Conversion Strategy</h4><span>CTAs, offers, funnel</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Call-to-Action</span><p class="bs-sub-content">${esc(d.conversion?.cta || '').replace(/\n/g,'<br>')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Offers / Hooks</span><p class="bs-sub-content">${esc(d.conversion?.offers || '').replace(/\n/g,'<br>')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Funnel Direction</span><p class="bs-sub-content">${esc(d.conversion?.funnel || '').replace(/\n/g,'<br>')}</p></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon yellow">📊</div><div><h4>Performance Metrics</h4><span>What to track and target</span></div></div>
            <div class="bs-body"><div class="metrics-grid">${metrics}</div></div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon purple">🖼️</div><div><h4>Graphic Post Creation Guidance</h4><span>Visual instructions for your creatives</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Visual Style Instructions</span><p class="bs-sub-content">${esc(d.graphicGuidance?.styleInstructions || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Layout Structure</span><p class="bs-sub-content">${esc(d.graphicGuidance?.layout || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Text Placement</span><p class="bs-sub-content">${esc(d.graphicGuidance?.textPlacement || '')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Example Headlines</span><p class="bs-sub-content">${esc(d.graphicGuidance?.headlines || '')}</p></div>
                <div class="bs-sub">
                    <span class="bs-sub-label">Do's and Don'ts</span>
                    <div class="dos-donts">
                        <div class="dos-col"><span class="dos-col-title">✅ Do's</span>${dos}</div>
                        <div class="donts-col"><span class="donts-col-title">❌ Don'ts</span>${donts}</div>
                    </div>
                </div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon cyan">🗓️</div><div><h4>Execution Plan</h4><span>Week-by-week roadmap to launch</span></div></div>
            <div class="bs-body">
                <div class="bs-sub"><span class="bs-sub-label">Week-wise Plan</span><div class="week-plan">${weeks}</div></div>
                <div class="bs-sub"><span class="bs-sub-label">Daily Content Flow</span><p class="bs-sub-content">${esc(d.executionPlan?.dailyFlow || '').replace(/\n/g,'<br>')}</p></div>
                <div class="bs-sub"><span class="bs-sub-label">Recommended Tools</span><div class="tools-list">${tools}</div></div>
            </div>
        </div>
        <div class="breakdown-section">
            <div class="bs-header"><div class="bs-icon orange">💡</div><div><h4>Pro Tips</h4><span>Expert advice to maximise performance</span></div></div>
            <div class="bs-body"><div class="pro-tips">${proTips}</div></div>
        </div>
    </div>`;
}

// ============================================================
// AI BRAND IMAGE GENERATION — Pollinations.ai (free, no key)
// ============================================================

async function generateBrandImages() {
    const btn     = document.getElementById('gen-images-btn');
    const btnText = document.getElementById('gen-images-text');
    const spinner = document.getElementById('gen-images-spinner');
    const grid    = document.getElementById('image-gen-grid');
    const c       = state.campaigns[state.selectedCampaignIndex];
    const a       = state.answers;

    btn.disabled          = true;
    btnText.style.display = 'none';
    spinner.style.display = 'block';
    grid.innerHTML        = '';

    // ── Staged loading sequence (2–3 sec) before showing anything ──
    const stages = [
        { icon: '🔍', text: 'Analysing your brand identity...' },
        { icon: '🎨', text: 'Crafting visual concepts...' },
        { icon: '✦',  text: 'Calibrating style & emotion...' },
        { icon: '✨', text: 'Preparing your brand images...' }
    ];

    const loaderEl = document.createElement('div');
    loaderEl.className = 'imggen-loader';
    loaderEl.innerHTML = `
        <div class="imggen-loader-inner">
            <div class="imggen-loader-icon" id="igl-icon">${stages[0].icon}</div>
            <div class="imggen-loader-text" id="igl-text">${stages[0].text}</div>
            <div class="imggen-loader-bar"><div class="imggen-loader-fill" id="igl-fill"></div></div>
        </div>`;
    grid.appendChild(loaderEl);

    const fill = document.getElementById('igl-fill');
    const icon = document.getElementById('igl-icon');
    const text = document.getElementById('igl-text');

    const stageMs = 650;
    for (let s = 0; s < stages.length; s++) {
        icon.textContent = stages[s].icon;
        text.textContent = stages[s].text;
        fill.style.width = `${((s + 1) / stages.length) * 100}%`;
        await sleep(stageMs);
    }
    await sleep(300);
    loaderEl.remove();

    // ── Build image jobs ──
    const seed = Date.now();
    const imageJobs = [
        {
            label: 'Brand Identity Sheet',
            desc:  'Logo · tagline · palette · brand values',
            prompt: `Professional brand identity board for "${a.productName}", ${a.personality} brand, dark background, large bold logo text top center, brand tagline "${c.tagline}", city skyline silhouette background, brand color swatches row at bottom, brand icons row, "STREETWEAR FOR THE BOLD" style footer bar, neon accent color highlights, clean grid layout, high resolution graphic design, brand kit sheet`
        },
        {
            label: 'Brand Mood Board',
            desc:  'Color palette · typography · product photos',
            prompt: `Complete brand mood board for "${a.productName}", ${a.personality} aesthetic, multi-panel grid layout: top large hero photo with logo overlay, middle row with color palette swatches labeled with hex codes, typography showcase panel showing font name and alphabet, brand essence keywords panel, product lifestyle photos in bottom row, brand icons panel, ${a.emotion} feeling, professional graphic design, brand style guide sheet`
        },
        {
            label: 'Ad Campaign Poster',
            desc:  'Bold campaign creative · hero visual',
            prompt: `Bold advertising campaign poster for "${a.productName}", campaign name "${c.name}", tagline "${c.tagline}", ${a.personality} brand, dramatic high contrast photography, massive bold typography overlay, ${a.emotion} emotion, product lifestyle photo background, brand logo bottom corner, neon accent color, award winning advertisement design, cinematic composition, street culture aesthetic`
        }
    ];

    // ── Render skeleton cards ──
    grid.innerHTML = imageJobs.map((job, i) => `
        <div class="img-card" id="img-card-${i}" style="animation-delay:${i * 0.1}s">
            <div class="img-card-header">
                <span class="img-card-label">${job.label}</span>
                <span class="img-card-desc">${job.desc}</span>
            </div>
            <div class="img-card-body" id="img-body-${i}">
                <div class="img-loading-wrap">
                    <div class="img-skeleton-shimmer"></div>
                    <div class="ai-loading-spinner" style="position:absolute;width:28px;height:28px;border-width:2px"></div>
                </div>
            </div>
            <div class="img-card-footer" id="img-footer-${i}" style="display:none">
                <a class="img-download-btn" id="img-dl-${i}" target="_blank" download>Download ↓</a>
            </div>
        </div>
    `).join('');

    btn.disabled          = false;
    btnText.style.display = 'inline';
    btnText.textContent   = '↺ Regenerate Images';
    spinner.style.display = 'none';

    // ── Load images ──
    imageJobs.forEach((job, i) => {
        const url    = `https://image.pollinations.ai/prompt/${encodeURIComponent(job.prompt)}?width=1024&height=1024&model=flux&nologo=true&seed=${seed + i}`;
        const body   = document.getElementById(`img-body-${i}`);
        const footer = document.getElementById(`img-footer-${i}`);
        const dlBtn  = document.getElementById(`img-dl-${i}`);

        const img = new Image();
        img.onload = () => {
            img.alt = job.label;
            img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;animation:fadeUp 0.6s ease';
            body.innerHTML = '';
            body.style.minHeight = '0';
            body.appendChild(img);
            dlBtn.href     = url;
            dlBtn.download = `${(a.productName || 'brand').replace(/\s+/g, '-')}-${job.label.replace(/\s+/g, '-')}.jpg`;
            footer.style.display = 'flex';
        };
        img.onerror = () => {
            body.innerHTML = `<div class="img-error">⚠️ Generation failed.<br>Try regenerating.</div>`;
        };
        img.src = url;
    });
}

// ============================================================
// FALLBACK CAMPAIGNS
// ============================================================

function buildCampaignsFallback(a) {
    const name      = a.productName || 'Your Product';
    const problem   = a.problem     || 'everyday challenges';
    const audience  = a.audience    || 'your target audience';
    const platforms = (a.platforms || 'Instagram').split(',').map(p => `• ${p.trim()}: targeted ads + organic content`).join('\n');
    return [
        { name: `The ${name} Story`, tagline: 'Real people. Real change.', coreIdea: `An emotional, story-driven campaign showing real people experiencing the problem ${name} solves — and the transformation after.`, audience, emotionalHook: 'Before-vs-after narrative viewers see themselves in.', keyMessage: `"${name} — because you deserve better."`, contentStrategy: '• Short narrative Reels (30–45 sec)\n• Behind-the-scenes Stories\n• Testimonial carousels', platformStrategy: platforms, adCopies: [`"${problem.slice(0,50)}? We built ${name} so you never deal with that again."`, `"Meet ${name}. The moment everything changed."`, `"This isn't just a product. This is the solution you've been waiting for."`] },
        { name: `No Excuses. Just ${name}.`, tagline: 'Say less. Do more.', coreIdea: 'A bold, zero-fluff campaign with punchy visuals challenging the audience to stop settling.', audience: `${audience} — frustrated with current alternatives`, emotionalHook: 'Hits the pain point directly, creates urgency to act now.', keyMessage: `"Stop settling. Start using ${name}."`, contentStrategy: '• Bold static ads\n• 6–10 sec video ads\n• Countdown Stories\n• Split-screen comparison Reels', platformStrategy: platforms, adCopies: [`"Still doing it the old way? ${name} changed the game."`, `"⚠️ Once you try ${name}, there's no going back."`, `"Tap now — see the difference →"`] },
        { name: `The ${name} Movement`, tagline: "You're not alone in this.", coreIdea: 'A community-first campaign making the audience feel like they are joining a movement, not just buying a product.', audience: `${audience} — community-driven people`, emotionalHook: 'Builds belonging and social proof through shared identity.', keyMessage: `"Join thousands who already switched to ${name}."`, contentStrategy: '• UGC repost campaign with branded hashtag\n• User shoutout Stories\n• Milestone celebration posts\n• Polls and Q&A', platformStrategy: platforms, adCopies: [`"Thousands already use ${name} daily. You next? 👀"`, `"We built this for people who get it. Are you one of them?"`, `"Tag a friend who needs ${name} 🙌 #${name.replace(/\s+/g,'')}"`] }
    ];
}

// ============================================================
// NAVIGATION
// ============================================================

function restartApp() {
    state.conversationHistory = [];
    state.answers             = {};
    state.campaigns           = [];
    state.selectedCampaignIndex = null;
    state.isWaitingForAI      = false;
    state.chatInitialized     = false;
    state.currentMode         = 'form';

    // Reset form
    ['f-product-name','f-description','f-problem','f-audience','f-competitors']
        .forEach(id => { document.getElementById(id).value = ''; });
    document.querySelectorAll('.chip.selected').forEach(c => c.classList.remove('selected'));
    clearError();
    setGenerating(false);

    // Reset chat
    chatMessages.innerHTML = '';
    userInput.value        = '';
    setInputDisabled(false);

    // Reset mode tabs to form
    document.getElementById('tab-form').classList.add('active');
    document.getElementById('tab-chat').classList.remove('active');
    document.getElementById('form-mode-panel').classList.add('active');
    document.getElementById('chat-mode-panel').classList.remove('active');

    document.getElementById('summary-card').innerHTML      = '';
    document.getElementById('campaigns-grid').innerHTML    = '';
    document.getElementById('breakdown-content').innerHTML = '';
    document.getElementById('image-gen-section').style.display = 'none';
    document.getElementById('image-gen-grid').innerHTML    = '';

    breakdownView.classList.remove('active');
    campaignsView.classList.remove('active');
    formView.classList.add('active');
    requestAnimationFrame(() => {
        document.documentElement.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
}

function goToCampaigns() {
    breakdownView.classList.remove('active');
    campaignsView.classList.add('active');
    requestAnimationFrame(() => {
        document.documentElement.scrollTop = 0;
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
}

// ============================================================
// CHAT UTILITIES
// ============================================================

let typingCounter = 0;

function showTyping() {
    const id = `typing-${++typingCounter}`;
    const el = document.createElement('div');
    el.id        = id;
    el.className = 'message bot-message typing-msg';
    el.innerHTML = `<span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span>`;
    chatMessages.appendChild(el);
    scrollBottom();
    return id;
}

function addBotMessage(text) {
    const el = document.createElement('div');
    el.className = 'message bot-message';
    el.innerHTML = esc(text).replace(/\n/g, '<br>');
    chatMessages.appendChild(el);
    scrollBottom();
}

function addUserMessage(text) {
    const el = document.createElement('div');
    el.className = 'message user-message';
    el.textContent = text;
    chatMessages.appendChild(el);
    scrollBottom();
}

function scrollBottom() {
    setTimeout(() => { chatMessages.scrollTop = chatMessages.scrollHeight; }, 60);
}

function setInputDisabled(val) {
    userInput.disabled = val;
    sendBtn.disabled   = val;
}

function removeEl(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
}

// ============================================================
// SHARED UTILITIES
// ============================================================

function inferProductType(desc) {
    const d = (desc || '').toLowerCase();
    if (d.includes('app') || d.includes('software') || d.includes('platform'))  return 'Digital Product / App';
    if (d.includes('kit') || d.includes('box') || d.includes('deliver'))         return 'Subscription / Product Kit';
    if (d.includes('service') || d.includes('consult') || d.includes('coach'))  return 'Service / Consulting';
    if (d.includes('food') || d.includes('drink') || d.includes('coffee'))       return 'Food & Beverage';
    if (d.includes('cloth') || d.includes('fashion') || d.includes('wear'))      return 'Fashion / Apparel';
    if (d.includes('health') || d.includes('fitness') || d.includes('wellness')) return 'Health & Wellness';
    return 'Consumer Product';
}

function esc(str) {
    return String(str || '')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;')
        .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
