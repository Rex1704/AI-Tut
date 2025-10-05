import os
import uuid
import re
import requests
import google.generativeai as genai
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import uvicorn

# --- Initialization ---
load_dotenv()
app = FastAPI()

# --- Static Files and HTML Serving ---
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# --- Configuration ---
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
DID_API_KEY = os.getenv("DID_API_KEY")

if not GEMINI_API_KEY or not DID_API_KEY:
    raise RuntimeError("API keys not found in .env file. Please check your configuration.")

genai.configure(api_key=GEMINI_API_KEY)
gemini_model = genai.GenerativeModel('gemini-pro-latest')

# --- Middleware (for handling requests from different origins) ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- In-memory Session Storage ---
SESSIONS = {}  # {session_id: {"content_lines": [], "pointer": 0}}


# --- Pydantic Models for Request Validation ---
class TopicRequest(BaseModel):
    topic: str
    subject: str | None = None


class QuestionRequest(BaseModel):
    question: str



@app.get("/d-id_avatars")
async def get_did_avatars(limit: int = 20):
    # Call D-ID get avatars endpoint
    url = "https://api.d-id.com/avatars"
    params = {"limit": limit}
    headers = {
        "Authorization": f"Basic {DID_API_KEY}",
        "Content-Type": "application/json"
    }
    resp = requests.get(url, headers=headers, params=params)
    data = resp.json()
    # Return to frontend
    return data

@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse("home.html", {"request": request})

@app.get("/select", response_class=HTMLResponse)
async def select_page(request: Request):
    return templates.TemplateResponse("select.html", {"request": request})

@app.get("/room", response_class=HTMLResponse)
async def room_page(request: Request):
    return templates.TemplateResponse("room.html", {"request": request})


# --- API Endpoints ---

@app.get("/config")
async def get_config():
    """Securely provide the D-ID API key to the frontend."""
    print("DEBUG: Frontend requested D-ID API key.")
    return JSONResponse({"did_api_key": DID_API_KEY})


SUBJECT_PROMPTS = {
    "maths": "You are a math tutor. Explain step by step and include practice problems with solutions.",
    "science": "You are a science tutor. Use real life examples and analogies.",
    "history": "You are a history tutor. Teach using storytelling and chronological flow."
}

@app.post("/generate_content")
async def generate_content(req: TopicRequest):
    """
    1. Generates educational content from Gemini based on a topic.
    2. Splits it into sentences.
    3. Stores it in a new session.
    4. Returns the content and session ID to the frontend.
    """
    subject = req.subject or "general"
    base_prompt = SUBJECT_PROMPTS.get(subject, "You are a helpful tutor.")
    prompt = f"{base_prompt}\n\nTopic: {req.topic}"
    topic = req.topic
    print(f"DEBUG: Received request to generate content for topic: '{topic}'")

    try:
        response = gemini_model.generate_content(prompt)
        learning_text = response.text

        # Split text into sentences more reliably
        content_lines = re.split(r'(?<=[.?!])\s+', learning_text.strip())
        content_lines = [line for line in content_lines if line]  # Remove empty lines

        session_id = str(uuid.uuid4())
        SESSIONS[session_id] = {"content_lines": content_lines, "pointer": 0}

        print(f"DEBUG: Generated content for session {session_id} with {len(content_lines)} lines.")

        return {"session_id": session_id, "content_lines": content_lines}

    except Exception as e:
        print(f"ERROR: Failed to generate content from Gemini. Details: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to generate content: {e}")


@app.post("/ask_question")
async def ask_question(req: QuestionRequest):
    """
    1. Takes a user's question.
    2. Gets an answer from Gemini.
    3. Returns the plain text answer to the frontend.
    (The frontend will then send this answer to D-ID)
    """
    question = req.question
    print(f"DEBUG: Received question: '{question}'")

    prompt = f"Answer this question clearly and concisely, assuming the user is a beginner: {question}"

    try:
        response = gemini_model.generate_content(prompt)
        answer = response.text

        print(f"DEBUG: Generated answer: '{answer[:50]}...'")

        return {"answer": answer}

    except Exception as e:
        print(f"ERROR: Failed to get answer from Gemini. Details: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to get answer: {e}")

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)