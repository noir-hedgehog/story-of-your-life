package timeline

import (
	"strings"
	"testing"
)

func TestUndatedImages(t *testing.T) {
	tl := new(Timeline)
	for _, counts := range []bool{false, true} {
		for _, undated := range []bool{false, true} {
			params := ItemSearchParams{
				DataType: []string{"image/*"}, Astructured: true,
				OnlyTotal: counts, Undated: undated, Offset: 100, Limit: 101,
			}
			q, args, err := tl.prepareSearchQuery(t.Context(), params)
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(q, "items.timestamp IS ?") != undated || !strings.Contains(q, "items.data_type LIKE") {
				t.Fatalf("incorrect scope for %+v: %s", params, q)
			}
			if strings.Contains(q, "OFFSET ?") == counts || strings.Count(q, "?") != len(args) {
				t.Fatalf("incorrect paging/bindings: %s %v", q, args)
			}
		}
	}
}
