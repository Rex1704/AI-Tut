'use strict';

// ACTION: Import the specific function from tutor.js
import { advancePointer } from './tutor.js';

let peerConnection;
let streamId;
let sessionId;
let apiKey; // Will be set by initializeDidApi
let currentTimer = null; // Track current auto-advance timer

const talkVideo = document.getElementById("talking-video");
const DEFAULT_AVATAR_URL = "https://raw.githubusercontent.com/Jaykef/gradio-practice/main/jaward.png";
const DEFAULT_VOICE = "en-US-JasonNeural";

// New function to set the API key from tutor.js
export function initializeDidApi(key) {
    apiKey = key;
}

//function setVideoElement(stream) {
//    if (!stream) return;
//    talkVideo.srcObject = stream;
//    talkVideo.loop = false;
//    talkVideo.play().catch(e => console.error("Video play failed:", e));
//}

function stopAllStreams() {
    if (talkVideo.srcObject) {
        talkVideo.srcObject.getTracks().forEach(track => track.stop());
        talkVideo.srcObject = null;
    }
}

function closePC(pc = peerConnection) {
    if (!pc) return;
    pc.close();
    peerConnection = null;
}

async function createPeerConnection(offer, iceServers) {
    if (!peerConnection) {
        peerConnection = new RTCPeerConnection({ iceServers });
        peerConnection.addEventListener('track', (event) => {
            setVideoElement(event.streams[0]);
        });
    }

    await peerConnection.setRemoteDescription(offer);
    const sessionClientAnswer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(sessionClientAnswer);
    return sessionClientAnswer;
}

export async function sendConnectionRequest(source_url = DEFAULT_AVATAR_URL) {
    if (!apiKey) throw new Error("D-ID API key not initialized.");

    stopAllStreams();
    closePC();

    const sessionResponse = await fetch("https://api.d-id.com/talks/streams", {
        method: 'POST',
        headers: {
            'Authorization': `${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ source_url })
    });

    const { id: newStreamId, offer, ice_servers: iceServers, session_id: newSessionId } = await sessionResponse.json();
    streamId = newStreamId;
    sessionId = newSessionId;

    const sessionClientAnswer = await createPeerConnection(offer, iceServers);

    await fetch(`https://api.d-id.com/talks/streams/${streamId}/sdp`, {
        method: 'POST',
        headers: {
            'Authorization': `${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ answer: sessionClientAnswer, session_id: sessionId })
    });
}

//export async function sendRenderRequest(textForRendering, voiceId = DEFAULT_VOICE) {
//    if (!peerConnection || peerConnection.connectionState === 'closed') {
//        throw new Error("Peer connection is not active. Please start a lesson first.");
//    }
//
//    await fetch(`https://api.d-id.com/talks/streams/${streamId}`, {
//        method: 'POST',
//        headers: {
//            'Authorization': `${apiKey}`,
//            'Content-Type': 'application/json'
//        },
//        body: JSON.stringify({
//            script: {
//                type: "text",
//                input: textForRendering,
//                provider: { type: "microsoft", voice_id: voiceId },
//                ssml: false // Using plain text, so set ssml to false
//            },
//            config: {
//                stitch: true,
//            },
//            session_id: sessionId
//        })
//    });
//}

function setVideoElement(stream) {
    if (!stream) return;

    talkVideo.srcObject = stream;
    talkVideo.loop = false;
    talkVideo.playsInline = true;

    // Hide video overlay when video starts
    const overlay = document.querySelector('.video-overlay');
    if (overlay) overlay.classList.add('hidden');

    talkVideo.play().catch(e => console.error("Video play failed:", e));
}
// ... (stopAllStreams, closePC, createPeerConnection, sendConnectionRequest remain the same)

// Text preprocessing function to clean Gemini response
function preprocessText(text) {
    return text
        // Remove excessive punctuation
        .replace(/[.]{2,}/g, '.')  // Replace multiple dots with single dot
        .replace(/[!]{2,}/g, '!')  // Replace multiple exclamations with single
        .replace(/[?]{2,}/g, '?')  // Replace multiple questions with single
        .replace(/[,]{2,}/g, ',')  // Replace multiple commas with single
        .replace(/[#]{2,}/g, '#')  // Replace multiple hashtags with single
        // Remove special characters that might cause issues
        .replace(/[^\w\s.,!?;:'"-]/g, '')  // Keep only alphanumeric, spaces, and basic punctuation
        // Clean up extra whitespace
        .replace(/\s+/g, ' ')  // Replace multiple spaces with single space
        .trim();  // Remove leading/trailing whitespace
}

// New: Add isInterrupt flag for Q&A
export async function sendRenderRequest(textForRendering, voiceId = DEFAULT_VOICE, isInterrupt = false) {
    if (!peerConnection || peerConnection.connectionState === 'closed') {
        throw new Error("Peer connection is not active. Please start a lesson first.");
    }

    const prepended = isInterrupt;
    
    // Preprocess the text before sending to D-ID
    const cleanedText = preprocessText(textForRendering);
    console.log(`Original: "${textForRendering.substring(0, 50)}..."`);
    console.log(`Cleaned: "${cleanedText.substring(0, 50)}..."`);

    const res = await fetch(`https://api.d-id.com/talks/streams/${streamId}`, {
        method: 'POST',
        headers: {
            'Authorization': `${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            script: {
                type: "text",
                input: cleanedText,
                provider: { type: "microsoft", voice_id: voiceId },
                ssml: false
            },
            config: {
                stitch: true,
                ...(prepended && { prepend_audio: true })
            },
            session_id: sessionId
        })
    });

    if (!res.ok) {
        throw new Error("Failed to send render request to D-ID");
    }

    // For D-ID streaming, we need to estimate duration and auto-advance
    if (!isInterrupt) {
        // Clear any existing timer
        if (currentTimer) {
            clearTimeout(currentTimer);
            currentTimer = null;
        }
        
        // Estimate duration based on text length (roughly 150 words per minute)
        const wordCount = cleanedText.split(' ').length;
        const estimatedDuration = Math.max(2000, (wordCount / 150) * 60 * 1000); // Minimum 2 seconds
        
        console.log(`Estimated duration: ${Math.round(estimatedDuration/1000)}s for ${wordCount} words`);
        
        // Auto-advance after estimated duration
        currentTimer = setTimeout(() => {
            console.log("Auto-advancing after estimated duration...");
            currentTimer = null;
            import('./tutor.js').then(module => {
                module.advancePointer();
            });
        }, estimatedDuration);
    }
    
    console.log(`Sent to D-ID: "${cleanedText.substring(0, 50)}..."`);
}


// Function to clear current timer
export function clearCurrentTimer() {
    if (currentTimer) {
        clearTimeout(currentTimer);
        currentTimer = null;
        console.log("Cleared current auto-advance timer");
    }
}

export async function sendDisconnectRequest() {
    if (!streamId || !sessionId) return;

    // Clear any pending timers
    clearCurrentTimer();

    await fetch(`https://api.d-id.com/talks/streams/${streamId}`, {
        method: 'DELETE',
        headers: {
            'Authorization': `${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ session_id: sessionId })
    });

    stopAllStreams();
    closePC();
    streamId = null;
    sessionId = null;
}