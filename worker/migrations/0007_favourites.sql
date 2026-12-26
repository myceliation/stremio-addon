-- Made for Guy. Counts loved and liked titles across all copies without reading every saved title.
CREATE INDEX IF NOT EXISTS items_hearts ON items (type, id, uid) WHERE list IN ('loved', 'liked');
