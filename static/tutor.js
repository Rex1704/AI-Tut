// /static/tutor.js
import { initializeDidApi, sendConnectionRequest, sendRenderRequest, sendDisconnectRequest } from './script.js';

// --- UI Elements ---
const startBtn = document.getElementById('startLesson');
const topicInput = document.getElementById('topic');
const playPauseBtn = document.getElementById('playPause');
const prevBtn = document.getElementById('prevLine');
const nextBtn = document.getElementById('nextLine');
const disconnectBtn = document.getElementById('disconnect');
const lineLabel = document.getElementById('lineLabel');
const sessionSpan = document.getElementById('sessionId');
const pointerSpan = document.getElementById('pointer');
const chatBox = document.getElementById('chat');
const askBtn = document.getElementById('askBtn');
const questionInput = document.getElementById('question');
const progressBar = document.getElementById('progressBar');

// --- State Variables ---
let sessionId = null;
let contentLines = [];
let pointer = 0; // The index of the first UNQUEUED line
//let currentPlayingIndex = -1; // Index of the line currently being spoken
let isPlaying = false;
let isHandlingQuestion = false;

let advanceTimer = null;

const AVATAR_URL = "https://raw.githubusercontent.com/Jaykef/gradio-practice/main/jaward.png";
const VOICE_ID = "en-US-JasonNeural";

// --- Helper Functions ---
function appendChat(cls, text) {
    const el = document.createElement('div');
    el.className = `msg ${cls}`;
    el.textContent = text;
    chatBox.appendChild(el);
    chatBox.scrollTop = chatBox.scrollHeight;
}

function updateUI() {
    lineLabel.textContent = `Line: ${pointer + 1} / ${contentLines.length || 0}`;
    sessionSpan.textContent = sessionId ?? '—';
    pointerSpan.textContent = pointer;
    const pct = contentLines.length ? Math.round(((pointer + 1) / contentLines.length) * 100) : 0;
    progressBar.style.width = `${pct}%`;
    playPauseBtn.textContent = isPlaying ? 'Pause' : 'Resume';
    
    // Disable/enable controls based on state
    const lessonLoaded = contentLines.length > 0;
    playPauseBtn.disabled = !lessonLoaded;
    prevBtn.disabled = !lessonLoaded || pointer === 0;
    nextBtn.disabled = !lessonLoaded || pointer >= contentLines.length - 1;
    askBtn.disabled = !sessionId;
}

// --- Backend API Calls ---
async function generateContentFromServer(topic) {
    appendChat('ai', 'Generating lesson content with Gemini... 🧠');
    const res = await fetch('/generate_content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic })
    });
    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Failed to generate content');
    }
    return res.json(); // Expected: { session_id, content_lines: [] }
}

async function askQuestionOnServer(questionText) {
    const res = await fetch('/ask_question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: questionText })
    });
    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Question failed');
    }
    return res.json(); // Expected: { answer: "..." }
}

// --- D-ID Streaming Control ---
async function playCurrentLine() {
    if (!sessionId || pointer < 0 || pointer >= contentLines.length) {
        console.log('End of lesson or invalid state.');
        isPlaying = false;
        updateUI();
        return;
    }

    const line = contentLines[pointer].trim();
    if (!line) {
        if (isPlaying) advancePointer();
        return;
    }

    // Clear any timers if they still exist from the previous attempt
    if (advanceTimer) clearTimeout(advanceTimer);

    appendChat('ai', line);
    console.log(`Sending line ${pointer + 1} to D-ID...`);

    try {
        // ACTION: Send the current line. We rely on script.js to call advancePointer()
        // when the video element fires 'onended'.
        await sendRenderRequest(line, VOICE_ID, false);

        // The D-ID API request is complete, but the video playback is just starting.
        // Execution now returns, waiting for the video.onended event via script.js.

    } catch (e) {
        console.error('D-ID render request failed:', e);
        appendChat('ai', '[Error: Could not play audio for this line]');
        pauseLesson();
    }
}
export function advancePointer() {
    if (isHandlingQuestion) return;

    if (pointer >= contentLines.length - 1) {
        isPlaying = false;
        updateUI();
        appendChat('ai', '✨ Lesson complete! ✨');
        return;
    }

    pointer++;
    updateUI();

    if (isPlaying) {
        console.log(`Auto-advancing to line ${pointer + 1}.`);
        playCurrentLine();
    }
}

function retreatPointer() {
    pointer = Math.max(0, pointer - 1);
    updateUI();
    if (isPlaying) playCurrentLine();
}

function pauseLesson() {
    isPlaying = false;
    updateUI();
}
function resumeLesson() {
    if (pointer >= contentLines.length) return;
    isPlaying = true;
    updateUI();
    playCurrentLine(); // <--- CRITICAL: Start the current line immediately
}
// --- Event Listeners ---
startBtn.onclick = async () => {
    const topic = topicInput.value?.trim();
    if (!topic) {
        alert('Please enter a topic to learn.');
        return;
    }

    startBtn.disabled = true;
    startBtn.textContent = 'Loading...';
    
    try {
        // 1. Establish D-ID connection
        appendChat('ai', 'Connecting to the AI tutor... 🎥');
        await sendConnectionRequest(AVATAR_URL);

        // 2. Request content from our backend
        const data = await generateContentFromServer(topic);
        sessionId = data.session_id;
        contentLines = data.content_lines;
        pointer = 0;
        
        appendChat('user', `Topic: ${topic}`);
        appendChat('ai', `Generated ${contentLines.length} segments. Starting lesson...`);

        // 3. Start playing automatically
        resumeLesson();

    } catch (err) {
        console.error(err);
        appendChat('ai', `An error occurred: ${err.message}`);
    } finally {
        startBtn.disabled = false;
        startBtn.textContent = 'Start Lesson';
        updateUI();
    }
};

playPauseBtn.onclick = () => {
    if (isPlaying) pauseLesson();
    else resumeLesson();
};

prevBtn.onclick = () => {
    pauseLesson();
    retreatPointer(); // This adjusts the 'pointer'
    // Play the new current line immediately
    playCurrentLine();
};

nextBtn.onclick = () => {
    pauseLesson();
    // Use the advancePointer logic directly but manually trigger play
    pointer = Math.min(contentLines.length - 1, pointer + 1);
    updateUI();
    // Play the new current line immediately
    playCurrentLine();
};

askBtn.onclick = async () => {
    const question = questionInput.value?.trim();
    if (!question || isHandlingQuestion) return;
    
    isHandlingQuestion = true;
    const wasPlaying = isPlaying;
    pauseLesson(); // Pause lesson playback to give control to Q&A

    appendChat('user', question);
    appendChat('ai', 'Thinking... 🤔');
    questionInput.value = '';
    askBtn.disabled = true;

    try {
        const response = await askQuestionOnServer(question);
        const answer = response.answer;
        appendChat('ai', answer);

        // Speak the answer via D-ID. This will PREPEND (interrupt) the existing stream.
        await sendRenderRequest(answer, VOICE_ID, true);

    } catch (err) {
        console.error(err);
        appendChat('ai', `Sorry, I couldn't get an answer: ${err.message}`);
    } finally {
        isHandlingQuestion = false;
        askBtn.disabled = false;

        // If the lesson was playing, resume it by calling the advance/play function
        if (wasPlaying) {
             appendChat('ai', 'Resuming lesson...');
             // The advancePointer call below will re-enable isPlaying and call playCurrentLine()
             // if the pointer is not at the end.
             resumeLesson();
        }
    }
};

async function queueNextLines() {
    if (!sessionId || pointer >= contentLines.length) {
        return; // End of lesson
    }

    const linesToQueue = contentLines.slice(pointer, pointer + QUEUE_SIZE);
    if (linesToQueue.length === 0) return;

    const textToQueue = linesToQueue.join(' '); // D-ID is generally better at processing a larger block

    try {
        await sendRenderRequest(textToQueue, VOICE_ID);

        // IMPORTANT: Increment pointer past the queued lines,
        // as they are now in D-ID's internal queue.
        pointer += linesToQueue.length;

        console.log(`Queued ${linesToQueue.length} lines. New pointer: ${pointer}`);
        updateUI();

    } catch (e) {
        console.error('D-ID queue request failed:', e);
        appendChat('ai', '[Error: Could not queue audio for lesson segment]');
        pauseLesson();
    }
}

// New: Central playback management. This is called when D-ID starts speaking an *utterance*.
// NOTE: For this simple implementation, we'll keep the UI pointer logic simple
// by updating the chat with the entire block of text sent to D-ID.
function startPlayingLessonBlock(textBlock) {
    appendChat('ai', textBlock);
    // Since we're sending a block of text, the UI pointer tracking becomes less precise.
    // The pointer (index of the *next unqueued line*) is the best we can do.
}

// New: Central playback management. This is called when D-ID finishes speaking an *utterance*.
// We will rely on a new callback from script.js for this.
export function onUtteranceEnded(text) {
    // If we're done with a block of text, check if we need to queue more.
    console.log('Utterance ended. Checking for more content to queue.');

    // The previous block is done, now queue more if needed.
    if (isPlaying && !isHandlingQuestion) {
        // A simple check to trigger more queuing.
        if (pointer < contentLines.length) {
            queueNextLines();
        } else {
             // True lesson end
            isPlaying = false;
            updateUI();
            appendChat('ai', '✨ Lesson complete! ✨');
        }
    }
}

//function pauseLesson() {
//    isPlaying = false;
//    updateUI();
//    // OPTIONAL: You might need a D-ID API call to truly pause the stream,
//    // but simply stopping auto-queueing usually works well enough.
//}

//function resumeLesson() {
//    if (pointer >= contentLines.length) return;
//    isPlaying = true;
//    updateUI();
//    // When resuming, only queue the next block if nothing is playing.
//    // We assume D-ID is paused/empty when this is called.
//    // To properly support a D-ID 'pause' and 'resume' functionality, you'd need
//    // to use the D-ID API's pause/resume talk-stream endpoints, which are not
//    // exposed in the current `script.js`.
//    if (pointer < contentLines.length) {
//        queueNextLines();
//    }
//}

// MANUAL Navigation (Prev/Next) is now complex and likely to break smooth streaming.
// A simpler approach is to treat Prev/Next as a manual jump/restart:
prevBtn.onclick = () => {
    pauseLesson();
    // To 'go back' we clear the queue and reset the pointer back one line block
    // Assuming each queue push was 5 lines, we reset by 5 lines, or just one block for simplicity.
    // This will cause a noticeable skip but is the simplest path.
    pointer = Math.max(0, pointer - QUEUE_SIZE);
    updateUI();

    // Re-queue the next block after a short delay
    setTimeout(() => {
        // You would need a D-ID API call to clear the queue here (not implemented in script.js)
        queueNextLines();
        // Since we can't reliably pause/resume a continuous stream queue,
        // we start playing again.
        isPlaying = true;
        updateUI();
    }, 100);
};

//nextBtn.onclick = () => {
//    pauseLesson();
//    // To 'go forward', we skip the next QUEUE_SIZE lines
//    pointer = Math.min(contentLines.length, pointer + QUEUE_SIZE);
//    updateUI();
//
//    setTimeout(() => {
//        // You would need a D-ID API call to clear the queue here
//        queueNextLines();
//        isPlaying = true;
//        updateUI();
//    }, 100);
//};


// ... (startBtn.onclick remains mostly the same, call resumeLesson at the end)

askBtn.onclick = async () => {
    const question = questionInput.value?.trim();
    if (!question || isHandlingQuestion) return;

    isHandlingQuestion = true;
    const wasPlaying = isPlaying;

    // Do NOT call pauseLesson, just pause auto-queueing
    // We want the current utterance to finish, then the question to be inserted.

    appendChat('user', question);
    appendChat('ai', 'Thinking... 🤔');
    questionInput.value = '';
    askBtn.disabled = true;
    pauseLesson();

    try {
        const response = await askQuestionOnServer(question);
        const answer = response.answer;
        appendChat('ai', answer);

        // Speak the answer via D-ID. This will PREPEND to the existing queue!
        // This is the correct way to interrupt in a continuous streaming setup.
        await sendRenderRequest(answer, VOICE_ID, true); // The third argument 'isQuestionInterrupt' is new

    } catch (err) {
        console.error(err);
        appendChat('ai', `Sorry, I couldn't get an answer: ${err.message}`);
    } finally {
        isHandlingQuestion = false;
        askBtn.disabled = false;

        if (wasPlaying) {
             appendChat('ai', 'Resuming lesson flow...');
             // ACTION: We must re-enable isPlaying.
             isPlaying = true;
             updateUI();
             // When the Q&A video finishes, it will fire 'onended' in script.js,
             // which calls advancePointer(), and because isPlaying is true,
             // the lesson will automatically resume.
        }
    }
    // ... (Q&A setup)
    // Stop the current lesson line immediately
};

disconnectBtn.onclick = async () => {
    await sendDisconnectRequest();
    pauseLesson();
    sessionId = null;
    contentLines = [];
    pointer = 0;
    updateUI();
    appendChat('ai', 'Disconnected.');
};

async function initialize() {
    try {
        // 1. Fetch the D-ID API key from our secure backend endpoint
        const res = await fetch('/config'); // <--- Critical API call
        const config = await res.json();
        initializeDidApi(config.did_api_key);
        console.log('D-ID API key initialized.');
        startBtn.disabled = false; // <-- The button is enabled ONLY if this succeeds
    } catch (error) {
        console.error('Failed to initialize API key:', error);
        appendChat('ai', 'Error: Could not connect to the backend to get configuration.');
    }
}

// Initial UI state
updateUI();
startBtn.disabled = true;
initialize();