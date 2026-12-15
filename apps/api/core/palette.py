"""Fast, bounded workspace lookup. Never invoke an LLM to navigate."""
from fastapi import APIRouter
from pydantic import BaseModel, Field
from apps.api.core.db import db
from apps.api.ingestion.routes import list_action_items
from apps.api.ingestion.routes import list_call_tasks, _is_aetherflow_company
from apps.api.cortex.routes import get_decisions

router = APIRouter()


class Lookup(BaseModel):
    query: str = Field(min_length=1, max_length=200)
    company: str = ""
    role: str = ""


@router.post("/api/lookup")
async def lookup(req: Lookup):
    terms = req.query.casefold().split()
    if not terms:
        return []
    groups = {}
    founder = req.role == "FOUNDER"

    def add(category, target, key, title, body, badge):
        title = title or key
        text = f"{key} {title} {body}".casefold()
        if any(word not in text for word in terms):
            return
        score = sum(word in title.casefold() for word in terms)
        if req.query.casefold().strip() in (str(key).casefold(), title.casefold()):
            score += len(terms) + 1
        offset = max(0, str(body).casefold().find(terms[0]) - 35)
        item = dict(id=key, title=title, subtitle=" ".join(str(body)[offset:offset+150].split()),
                    badge=badge, category=category, targetWorkspace=target, targetId=key)
        groups.setdefault(category, []).append((score, item))

    rows = db.get_connection().execute("""
        SELECT doc_id,filename,content,department FROM documents
        WHERE (? OR is_demo=0) AND (? OR upper(clearance)='ALL_TEAM')
        ORDER BY ingested_at DESC
    """, (not req.company or _is_aetherflow_company(req.company), founder))
    for row in rows:
        add("Documents", "knowledge", *row)
    for task in list_action_items(req.company, None, None, None):
        add("Action Items", "knowledge", task.id, task.title or task.description,
            f"{task.owner} · {task.description}", task.status)
    if founder:
        for decision in await get_decisions(req.company or None, None):
            add("Decisions", "decisions", decision.id, decision.title,
                f"{decision.context} {decision.chosen_option}", decision.lifecycle_status)
    if req.role in {"FOUNDER", "SALES", "PRODUCT"}:
        for call in list_call_tasks(req.company or None, None)["calls"]:
            add("Calls", "calls", call["call_id"], call["client_name"], call["summary"], call["sentiment"])
    return [dict(category=category, items=[item for _, item in sorted(entries, key=lambda pair: -pair[0])[:8]])
            for category, entries in sorted(groups.items(), key=lambda group: -max(row[0] for row in group[1]))]
