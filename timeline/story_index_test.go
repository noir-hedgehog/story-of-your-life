package timeline

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStoryIndex(t *testing.T) {
	text := strings.Repeat("墨", 400) + "END"
	path := "data/private.jpg"
	name := "阿遥"
	id := uint64(2)
	owner := uint64(1)
	row := ItemRow{ID: 3, DataFile: &path, DataText: &text, Metadata: json.RawMessage(`{"Title":"晚餐","Keywords":["旅行"],"Camera":"secret"}`)}
	results := SearchResults{Items: []*SearchResult{{ItemRow: row, Entity: &relatedEntity{ID: &owner, Name: &name},
		Related: []Related{{ToEntity: &relatedEntity{Name: &name, ID: &id}}}}}}
	for _, private := range []bool{true, false} {
		buf, err := json.Marshal(results.StoryIndex(private))
		if err != nil {
			t.Fatal(err)
		}
		body := string(buf)
		if private && body != `{"items":[{"id":3}]}` {
			t.Fatal("private index included content")
		}
		if !private && (!strings.Contains(body, "晚餐 旅行 墨") || strings.Count(body, "阿遥") != 1) {
			t.Fatal("missing metadata or duplicate person")
		}
		for _, bad := range []string{"END", "secret", "private.jpg", "�"} {
			if strings.Contains(body, bad) {
				t.Fatal("unexpected index field", bad)
			}
		}
	}
}
