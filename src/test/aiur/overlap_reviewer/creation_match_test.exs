defmodule Aiur.OverlapReviewer.CreationMatchTest do
  use ExUnit.Case, async: true

  alias Aiur.OverlapReviewer.Matcher

  test "find ranks title, body, and path matches using the same overlap reviewer" do
    body = "Archived uploads stall after retrying multipart storage transfers."
    title_match = Matcher.creation_document(2, "Repair archive retries", "")
    body_match = Matcher.creation_document(3, "Storage watchdog concerns", body)
    path_match = Matcher.creation_document(4, "Stream shutdown ordering", "Inspect src/archive.ts.")
    unrelated = Matcher.creation_document(5, "Missing accessibility labels", "")

    assert [{^title_match, title}, {^body_match, description}, {^path_match, path}] =
             Matcher.find("Repair archive retries", body, ["src/archive.ts"], [path_match, unrelated, body_match, title_match])

    assert title.title_terms == ["archive", "repair", "retries"]
    assert Enum.member?(description.body_terms, "multipart")
    assert path.files == ["src/archive.ts"]
  end
end
