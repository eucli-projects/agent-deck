package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gorilla/websocket"
)

func TestServiceCreatesReferenceDataFiles(t *testing.T) {
	t.Setenv("FW_APP_DATA_DIR", t.TempDir())
	svc, err := newService()
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureReady(); err != nil {
		t.Fatal(err)
	}

	for _, name := range []string{settingsFile, metaFile, migrationsFile} {
		if _, err := os.Stat(filepath.Join(svc.dataDir, name)); err != nil {
			t.Fatalf("expected %s to exist: %v", name, err)
		}
	}
}

func TestSettingsRoundTripAndBlankFallback(t *testing.T) {
	t.Setenv("FW_APP_DATA_DIR", t.TempDir())
	svc, err := newService()
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureReady(); err != nil {
		t.Fatal(err)
	}

	saved, err := svc.saveSettings("  custom message  ")
	if err != nil {
		t.Fatal(err)
	}
	loaded, err := svc.readSettings()
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Message != saved.Message || loaded.Message != "custom message" {
		t.Fatalf("message = %q, want custom message", loaded.Message)
	}

	fallback, err := svc.saveSettings("   ")
	if err != nil {
		t.Fatal(err)
	}
	if fallback.Message != defaultMessage {
		t.Fatalf("blank fallback message = %q, want %q", fallback.Message, defaultMessage)
	}
}

func TestEnsureReadyFailsOnCorruptSettingsWithoutOverwriting(t *testing.T) {
	dir := t.TempDir()
	corrupt := []byte("{corrupt settings json")
	settingsPath := filepath.Join(dir, settingsFile)
	if err := os.WriteFile(settingsPath, corrupt, 0o644); err != nil {
		t.Fatal(err)
	}

	t.Setenv("FW_APP_DATA_DIR", dir)
	svc, err := newService()
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureReady(); err == nil {
		t.Fatal("expected ensureReady to fail on corrupt settings.json")
	}

	after, err := os.ReadFile(settingsPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(after, corrupt) {
		t.Fatalf("corrupt settings.json was overwritten: got %q", string(after))
	}
}

func TestEnsureReadyFailsOnCorruptMigrationsAndFutureVersion(t *testing.T) {
	t.Run("corrupt migrations", func(t *testing.T) {
		dir := t.TempDir()
		corrupt := []byte("{corrupt migrations")
		ledgerPath := filepath.Join(dir, migrationsFile)
		if err := os.WriteFile(ledgerPath, corrupt, 0o644); err != nil {
			t.Fatal(err)
		}

		t.Setenv("FW_APP_DATA_DIR", dir)
		svc, err := newService()
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.ensureReady(); err == nil {
			t.Fatal("expected ensureReady to fail on corrupt _migrations.json")
		}
		after, err := os.ReadFile(ledgerPath)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(after, corrupt) {
			t.Fatalf("corrupt _migrations.json was overwritten: got %q", string(after))
		}
	})

	t.Run("future dataVersion", func(t *testing.T) {
		dir := t.TempDir()
		future := migrationsLedger{SchemaVersion: dataSchemaVersion, DataVersion: dataVersion + 1, Applied: []migrationEntry{}}
		if err := writeJSON(filepath.Join(dir, migrationsFile), future); err != nil {
			t.Fatal(err)
		}

		t.Setenv("FW_APP_DATA_DIR", dir)
		svc, err := newService()
		if err != nil {
			t.Fatal(err)
		}
		err = svc.ensureReady()
		if err == nil || !strings.Contains(err.Error(), "newer than supported version") {
			t.Fatalf("expected newer version error, got %v", err)
		}
	})
}

func TestWebSocketAuthAndRpcRoundTrip(t *testing.T) {
	t.Setenv("FW_APP_DATA_DIR", t.TempDir())
	svc, err := newService()
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureReady(); err != nil {
		t.Fatal(err)
	}

	const sessionToken = "test-session-token-001"
	ts := httptest.NewServer(newHTTPHandler(sessionToken, svc))
	defer ts.Close()

	// 未鉴权请求必须被 401 拒绝。
	resp, err := http.Get(ts.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status = %d, want 401", resp.StatusCode)
	}

	wsURL := "ws" + strings.TrimPrefix(ts.URL, "http") + "?token=" + sessionToken
	conn, wsResp, err := websocket.DefaultDialer.Dial(wsURL, nil)
	if wsResp != nil && wsResp.Body != nil {
		defer func() { _ = wsResp.Body.Close() }()
	}
	if err != nil {
		t.Fatalf("dial websocket failed: %v", err)
	}
	defer func() { _ = conn.Close() }()

	call := func(id, method string, params any) responseFrame {
		rawParams, err := json.Marshal(params)
		if err != nil {
			t.Fatal(err)
		}
		if err := conn.WriteJSON(requestFrame{ID: id, Type: "request", Method: method, Params: rawParams}); err != nil {
			t.Fatal(err)
		}
		var reply responseFrame
		if err := conn.ReadJSON(&reply); err != nil {
			t.Fatal(err)
		}
		return reply
	}

	health := call("1", "deck.health", map[string]any{})
	if !health.OK {
		t.Fatalf("health failed: %+v", health.Error)
	}

	saved := call("2", "deck.settings.save", map[string]any{"message": "rpc-updated"})
	if !saved.OK {
		t.Fatalf("settings.save failed: %+v", saved.Error)
	}

	got := call("3", "deck.settings.get", map[string]any{})
	if !got.OK {
		t.Fatalf("settings.get failed: %+v", got.Error)
	}
	resultMap, ok := got.Result.(map[string]any)
	if !ok || resultMap["message"] != "rpc-updated" {
		t.Fatalf("unexpected settings.get result: %+v", got.Result)
	}

	echo := call("4", "deck.echo", map[string]any{"ping": "pong"})
	if !echo.OK {
		t.Fatalf("echo failed: %+v", echo.Error)
	}

	unknown := call("5", "deck.nonexistent", map[string]any{})
	if unknown.OK {
		t.Fatal("expected unknown method to fail")
	}
}

func TestSettingsSchedulerAndDesksCompatibilityAndPartialPatch(t *testing.T) {
	dir := t.TempDir()
	// 写入旧版 settings.json（不含 scheduler / desks 字段），验证 100% 向后兼容。
	legacy := `{"schemaVersion":1,"dataVersion":1,"message":"legacy-msg","updatedAt":"2026-12-01T00:00:00Z"}`
	if err := os.WriteFile(filepath.Join(dir, settingsFile), []byte(legacy), 0o644); err != nil {
		t.Fatal(err)
	}

	t.Setenv("FW_APP_DATA_DIR", dir)
	svc, err := newService()
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ensureReady(); err != nil {
		t.Fatalf("ensureReady failed on legacy settings: %v", err)
	}

	loaded, err := svc.readSettings()
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Message != "legacy-msg" || len(loaded.Scheduler) != 0 || len(loaded.Desks) != 0 {
		t.Fatalf("unexpected legacy read: %+v", loaded)
	}

	// 局部写入 scheduler，保留既有 message，且不得写坏旧字段。
	schedulerRaw := json.RawMessage(`{"url":"http://127.0.0.1:9380","apiKey":"secret-k"}`)
	afterScheduler, err := svc.updateSettings(settingsPatch{Scheduler: schedulerRaw})
	if err != nil {
		t.Fatalf("save scheduler failed: %v", err)
	}
	if afterScheduler.Message != "legacy-msg" || len(afterScheduler.Desks) != 0 {
		t.Fatalf("unexpected state after scheduler save: %+v", afterScheduler)
	}

	// 再局部写入 desks，必须保留已保存的 scheduler。
	desksRaw := json.RawMessage(`{"activeDeskId":"desk-default","spaces":{"desks":[{"id":"desk-default","name":"默认桌面","color":"","items":[],"createdAt":1,"updatedAt":1}]}}`)
	afterDesks, err := svc.updateSettings(settingsPatch{Desks: desksRaw})
	if err != nil {
		t.Fatalf("save desks failed: %v", err)
	}
	if string(afterDesks.Scheduler) == "" || string(afterDesks.Desks) == "" || afterDesks.Message != "legacy-msg" {
		t.Fatalf("expected scheduler + desks + message preserved: %+v", afterDesks)
	}

	// 非对象载荷必须快速失败，不静默污染持久化文件。
	if _, err := svc.updateSettings(settingsPatch{Scheduler: json.RawMessage(`"not-an-object"`)}); err == nil {
		t.Fatal("expected non-object scheduler patch to fail")
	}
	if _, err := svc.updateSettings(settingsPatch{Desks: json.RawMessage(`[1,2,3]`)}); err == nil {
		t.Fatal("expected non-object desks patch to fail")
	}
}
