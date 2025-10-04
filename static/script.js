'use strict';

// ACTION: Import the specific function from tutor.js
import { advancePointer } from './tutor.js';

let peerConnection;
let streamId;
let sessionId;
let apiKey; // Will be set by initializeDidApi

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

    // ACTION: Restore the onended listener
    talkVideo.onended = () => {
        console.log("Video playback finished. Advancing pointer...");
        // ACTION: Use a small setTimeout (e.g., 50ms) as a buffer.
        // This is a common pattern to avoid race conditions with WebRTC streams
        // and provides a stable moment for the browser to process the 'ended' state.
        setTimeout(advancePointer, 50);
    };

    talkVideo.play().catch(e => console.error("Video play failed:", e));
}
// ... (stopAllStreams, closePC, createPeerConnection, sendConnectionRequest remain the same)

// New: Add isInterrupt flag for Q&A
export async function sendRenderRequest(textForRendering, voiceId = DEFAULT_VOICE, isInterrupt = false) {
    if (!peerConnection || peerConnection.connectionState === 'closed') {
        throw new Error("Peer connection is not active. Please start a lesson first.");
    }

    const prepended = isInterrupt;

    await fetch(`https://api.d-id.com/talks/streams/${streamId}`, {
        method: 'POST',
        headers: {
            'Authorization': `${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            script: {
                type: "text",
                input: textForRendering,
                provider: { type: "microsoft", voice_id: voiceId },
                ssml: false
            },
            config: {
                stitch: true,
                // Add the prepended configuration
                ...(prepended && { prepend_audio: true })
            },
            session_id: sessionId
        })
    });
}

export async function sendDisconnectRequest() {
    if (!streamId || !sessionId) return;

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