"""Tests for Session CRUD, atomic Line replacement, validation, and cascades."""

from httpx import AsyncClient

from app.config import Settings


async def test_session_crud_lifecycle(client: AsyncClient) -> None:
    """Create, list, fetch, rename, and delete a session with `{detail, code}` on 404."""
    created = await client.post("/api/sessions", json={"name": "  Studio Session  "})
    assert created.status_code == 201
    session_data = created.json()
    assert session_data["name"] == "Studio Session"
    session_id = session_data["id"]

    listed = await client.get("/api/sessions")
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [session_id]

    fetched = await client.get(f"/api/sessions/{session_id}")
    assert fetched.status_code == 200
    assert fetched.json()["lines"] == []

    patched = await client.patch(f"/api/sessions/{session_id}", json={"name": "Renamed"})
    assert patched.status_code == 200
    assert patched.json()["name"] == "Renamed"

    deleted = await client.delete(f"/api/sessions/{session_id}")
    assert deleted.status_code == 204

    missing = await client.get(f"/api/sessions/{session_id}")
    assert missing.status_code == 404
    err = missing.json()
    assert err["code"] == "session_not_found"
    assert isinstance(err["detail"], str)


async def test_session_rejects_blank_name_with_consistent_error(client: AsyncClient) -> None:
    """Blank session names fail with 422 and `{detail, code}` JSON."""
    response = await client.post("/api/sessions", json={"name": "   "})
    assert response.status_code == 422
    payload = response.json()
    assert payload["code"] == "validation_error"
    assert isinstance(payload["detail"], str)


async def test_put_lines_replaces_atomically_and_validates_bounds(client: AsyncClient) -> None:
    """PUT /sessions/{id}/lines replaces atomically and rejects >100 or out-of-range lines."""
    created = await client.post("/api/sessions", json={"name": "Lines"})
    session_id = created.json()["id"]

    initial_lines = [
        {"ax": 0.1, "ay": 0.2, "bx": 0.8, "by": 0.9, "hue_index": 0},
        {"ax": 0.0, "ay": 1.0, "bx": 1.0, "by": 0.0, "hue_index": 2},
    ]
    put_ok = await client.put(f"/api/sessions/{session_id}/lines", json=initial_lines)
    assert put_ok.status_code == 200
    assert len(put_ok.json()) == 2

    # Too many lines (> max_lines_per_session = 100) must fail and preserve existing lines.
    too_many = [
        {"ax": 0.1, "ay": 0.1, "bx": 0.2, "by": 0.2, "hue_index": 1}
        for _ in range(Settings().max_lines_per_session + 1)
    ]
    put_too_many = await client.put(f"/api/sessions/{session_id}/lines", json=too_many)
    assert put_too_many.status_code == 422
    assert put_too_many.json()["code"] == "too_many_lines"

    # Out-of-range coordinates must fail and preserve existing lines.
    out_of_range = [{"ax": -0.1, "ay": 0.2, "bx": 0.5, "by": 1.2, "hue_index": 0}]
    put_bad_coords = await client.put(f"/api/sessions/{session_id}/lines", json=out_of_range)
    assert put_bad_coords.status_code == 422
    assert put_bad_coords.json()["code"] == "validation_error"

    after_failures = await client.get(f"/api/sessions/{session_id}/lines")
    assert after_failures.status_code == 200
    assert len(after_failures.json()) == 2
    assert after_failures.json()[1]["hue_index"] == 2

    # Replacing with a smaller valid set replaces previous lines completely.
    replacement = [{"ax": 0.25, "ay": 0.25, "bx": 0.75, "by": 0.75, "hue_index": 4}]
    put_replace = await client.put(f"/api/sessions/{session_id}/lines", json=replacement)
    assert put_replace.status_code == 200
    assert len(put_replace.json()) == 1

    final_lines = await client.get(f"/api/sessions/{session_id}/lines")
    assert len(final_lines.json()) == 1
    assert final_lines.json()[0]["hue_index"] == 4


async def test_delete_session_cascades_lines_and_detaches_recording(client: AsyncClient) -> None:
    """Deleting a session removes its lines and keeps attached recordings with null session_id."""
    session = (await client.post("/api/sessions", json={"name": "Cascade"})).json()
    session_id = session["id"]

    await client.put(
        f"/api/sessions/{session_id}/lines",
        json=[{"ax": 0.2, "ay": 0.2, "bx": 0.9, "by": 0.9, "hue_index": 0}],
    )
    upload = await client.post(
        "/api/recordings",
        data={"session_id": session_id},
        files={"file": ("clip.webm", b"webm-bytes", "video/webm")},
    )
    assert upload.status_code == 201
    recording_id = upload.json()["id"]

    deleted = await client.delete(f"/api/sessions/{session_id}")
    assert deleted.status_code == 204

    lines_after = await client.get(f"/api/sessions/{session_id}/lines")
    assert lines_after.status_code == 404

    recording_after = await client.get(f"/api/recordings/{recording_id}")
    assert recording_after.status_code == 200
    assert recording_after.json()["session_id"] is None
