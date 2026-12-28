package timeline

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"
)

// StoryIndex is a projection of already anonymized search results. Long bodies,
// file paths, attributes, coordinates and related documents stay off the cover.
func (results SearchResults) StoryIndex(typesOnly bool) map[string]any {
	type person struct {
		ID   uint64 `json:"id"`
		Name string `json:"name"`
	}
	type entry struct {
		ID             uint64     `json:"id"`
		Timestamp      *time.Time `json:"timestamp,omitempty"`
		Type           *string    `json:"data_type,omitempty"`
		Classification *string    `json:"classification,omitempty"`
		Hints          string     `json:"hints,omitempty"`
		People         []person   `json:"people,omitempty"`
		Starred        bool       `json:"starred,omitempty"`
	}
	entries := make([]entry, 0, len(results.Items))
	for _, item := range results.Items {
		e := entry{ID: item.ID, Timestamp: item.Timestamp, Type: item.DataType, Classification: item.Classification}
		if !typesOnly {
			e.Starred = item.Starred != nil && *item.Starred > 0
			var hints []string
			var meta map[string]any
			if json.Unmarshal(item.Metadata, &meta) == nil {
				for _, key := range []string{"Title", "Description", "Caption", "Keywords", "Subject"} {
					switch v := meta[key].(type) {
					case string:
						hints = append(hints, v)
					case []any:
						for _, word := range v {
							if s, ok := word.(string); ok {
								hints = append(hints, s)
							}
						}
					}
				}
			}
			for _, value := range []*string{item.Filename, item.DataText} {
				if value != nil {
					hints = append(hints, *value)
				}
			}
			e.Hints = strings.Join(hints, " ")
			const maxChars = 384
			n := 0
			for pos := range e.Hints {
				if n == maxChars {
					e.Hints = e.Hints[:pos]
					break
				}
				n++
			}
			add := func(p *relatedEntity) {
				if p != nil && p.ID != nil && *p.ID > 1 && p.Name != nil && strings.TrimSpace(*p.Name) != "" {
					e.People = append(e.People, person{*p.ID, *p.Name})
				}
			}
			add(item.Entity)
			for _, rel := range item.Related {
				add(rel.FromEntity)
				add(rel.ToEntity)
			}
		}
		entries = append(entries, e)
	}
	return map[string]any{"items": entries}
}

// Match both directions of person-to-item edges, plus ownership. Use the
// usual related entity fields so anonymization still runs before projection.
func storyPeople(ctx context.Context, tx *sql.Tx, items []*SearchResult) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]uint64, 0, len(items))
	byID := make(map[uint64]*SearchResult, len(items))
	for _, item := range items {
		ids = append(ids, item.ID)
		byID[item.ID] = item
		item.Entity = nil
	}
	page, err := json.Marshal(ids)
	if err != nil {
		return err
	}
	rows, err := tx.QueryContext(ctx, `
		WITH page AS (SELECT value AS id FROM json_each(?)),
		links(item,attr) AS (
			SELECT id,attribute_id FROM items WHERE id IN page
			UNION ALL SELECT from_item_id,to_attribute_id FROM relationships WHERE from_item_id IN page
			UNION ALL SELECT to_item_id,from_attribute_id FROM relationships WHERE to_item_id IN page
		)
		SELECT DISTINCT links.item,e.id,e.name FROM links
		JOIN entity_attributes ea ON ea.attribute_id=links.attr
		JOIN entities e ON e.id=ea.entity_id
		JOIN entity_types et ON et.id=e.type_id
		WHERE et.name='person' AND e.id>1 AND e.hidden IS NULL AND e.deleted IS NULL AND e.name IS NOT NULL
		ORDER BY links.item,e.id`, string(page))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id uint64
		var p relatedEntity
		if err := rows.Scan(&id, &p.ID, &p.Name); err != nil {
			return err
		}
		item := byID[id]
		item.Related = append(item.Related, Related{ToEntity: &p})
	}
	return rows.Err()
}
