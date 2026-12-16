import json
import os
import random
import uuid
from typing import Dict, List, Tuple

from app.schemas import (
    ListeningItemPublic,
    ObjectiveQuestionPublic,
    PronunciationPassageOut,
    ReadingPassagePublic,
    SpeakingQuestionOut,
)

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data")


def _load_json(filename: str) -> dict:
    path = os.path.join(DATA_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def load_speaking_bank() -> List[Dict]:
    data = _load_json("speaking_questions.json")
    categories = data.get("categories", [])
    all_questions: List[Dict] = []
    for cat in categories:
        cat_id = cat["id"]
        cat_name = cat["name"]
        for q in cat["questions"]:
            all_questions.append(
                {
                    "id": q["id"],
                    "category": cat_id,
                    "category_name": cat_name,
                    "prompt": q["prompt"],
                }
            )
    return all_questions


def select_speaking_questions(seed: str) -> Tuple[List[SpeakingQuestionOut], List[SpeakingQuestionOut]]:
    """
    Reproducibly selects 3 Open Response questions (40s, 60s, 100s) and
    2 Challenge Questions (90s, 90s) from the 30-question bank with zero repeats.
    Challenge questions are preferentially drawn from reasoning/problem-solving/creative/hypothetical categories.
    """
    rng = random.Random(seed)
    all_questions = load_speaking_bank()
    if len(all_questions) < 5:
        raise RuntimeError("Speaking question bank must contain at least 5 questions.")

    open_timings = [40, 60, 100]
    challenge_timings = [90, 90]

    challenge_preferred_cats = {
        "situational_problem_solving",
        "creative_thinking",
        "famous_hypothetical",
    }
    challenge_pool = [q for q in all_questions if q["category"] in challenge_preferred_cats]
    rng.shuffle(challenge_pool)
    selected_challenge_raw = challenge_pool[:2]
    used_ids = {q["id"] for q in selected_challenge_raw}

    open_pool = [q for q in all_questions if q["id"] not in used_ids]
    rng.shuffle(open_pool)
    selected_open_raw = open_pool[:3]

    open_questions = [
        SpeakingQuestionOut(
            id=q["id"],
            category=q["category"],
            category_name=q["category_name"],
            prompt=q["prompt"],
            part="open_response",
            time_limit_seconds=open_timings[idx],
        )
        for idx, q in enumerate(selected_open_raw)
    ]

    challenge_questions = [
        SpeakingQuestionOut(
            id=q["id"],
            category=q["category"],
            category_name=q["category_name"],
            prompt=q["prompt"],
            part="challenge",
            time_limit_seconds=challenge_timings[idx],
        )
        for idx, q in enumerate(selected_challenge_raw)
    ]

    return open_questions, challenge_questions


def select_pronunciation_passage(seed: str) -> PronunciationPassageOut:
    data = _load_json("pronunciation_passages.json")
    passages = data.get("passages", [])
    rng = random.Random(f"{seed}-pron")
    chosen = rng.choice(passages)
    return PronunciationPassageOut(
        id=chosen["id"],
        title=chosen["title"],
        text=chosen["text"],
        prep_seconds=chosen.get("prep_seconds", 8),
        record_seconds=chosen.get("record_seconds", 60),
    )


def get_listening_public() -> List[ListeningItemPublic]:
    data = _load_json("listening_items.json")
    return [
        ListeningItemPublic(
            id=item["id"],
            title=item["title"],
            category=item["category"],
            speaker_profile=item["speaker_profile"],
            audio_url=item["audio_url"],
            questions=[
                ObjectiveQuestionPublic(
                    id=q["id"],
                    skill=q["skill"],
                    prompt=q["prompt"],
                    options=q["options"],
                )
                for q in item["questions"]
            ],
        )
        for item in data.get("items", [])
    ]


def get_listening_answer_key() -> List[Dict]:
    data = _load_json("listening_items.json")
    rows: List[Dict] = []
    for item in data.get("items", []):
        for q in item["questions"]:
            rows.append(
                {
                    "question_id": q["id"],
                    "item_id": item["id"],
                    "item_title": item["title"],
                    "skill": q["skill"],
                    "prompt": q["prompt"],
                    "options": q["options"],
                    "correct_index": q["correct_index"],
                    "explanation": q["explanation"],
                }
            )
    return rows


def get_reading_public() -> List[ReadingPassagePublic]:
    data = _load_json("reading_passages.json")
    return [
        ReadingPassagePublic(
            id=p["id"],
            level=p["level"],
            title=p["title"],
            text=p["text"],
            questions=[
                ObjectiveQuestionPublic(
                    id=q["id"],
                    skill=q["skill"],
                    prompt=q["prompt"],
                    options=q["options"],
                )
                for q in p["questions"]
            ],
        )
        for p in data.get("passages", [])
    ]


def get_reading_answer_key() -> List[Dict]:
    data = _load_json("reading_passages.json")
    rows: List[Dict] = []
    for p in data.get("passages", []):
        for q in p["questions"]:
            rows.append(
                {
                    "question_id": q["id"],
                    "item_id": p["id"],
                    "item_title": f"{p['title']} ({p['level']})",
                    "skill": q["skill"],
                    "prompt": q["prompt"],
                    "options": q["options"],
                    "correct_index": q["correct_index"],
                    "explanation": q["explanation"],
                }
            )
    return rows


def generate_attempt_seed() -> str:
    return uuid.uuid4().hex[:16]
