package main

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestProxy(t *testing.T) {
	servidor := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(cabeceraClave) != "" {
			t.Error("la clave local no debe llegar al servidor")
		}
		http.SetCookie(w, &http.Cookie{Name: "romm_session", Value: "x"})
		io.WriteString(w, r.Method+" "+r.URL.RequestURI()+" "+r.Header.Get("Authorization"))
	}))
	defer servidor.Close()
	destino, _ := url.Parse(servidor.URL)
	clave := "clave-de-prueba-123456"
	local := httptest.NewServer(nuevoProxy(destino, (&net.Dialer{Timeout: time.Second}).DialContext, clave))
	defer local.Close()

	pedir := func(metodo, ruta string, cab map[string]string) (*http.Response, string) {
		req, _ := http.NewRequest(metodo, local.URL+ruta, nil)
		for k, v := range cab {
			req.Header.Set(k, v)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res, string(b)
	}

	if res, _ := pedir("GET", "/api/platforms", nil); res.StatusCode != 401 {
		t.Fatalf("sin clave: esperaba 401, llegó %d", res.StatusCode)
	}
	if res, _ := pedir("GET", "/api/platforms", map[string]string{cabeceraClave: clave, "Origin": "https://malo.example"}); res.StatusCode != 403 {
		t.Fatalf("origen ajeno: esperaba 403, llegó %d", res.StatusCode)
	}
	res, cuerpo := pedir("GET", "/api/roms?platform_ids=3", map[string]string{cabeceraClave: clave, "Authorization": "Bearer abc", "Origin": "http://tauri.localhost"})
	if res.StatusCode != 200 || cuerpo != "GET /api/roms?platform_ids=3 Bearer abc" {
		t.Fatalf("reenvío: %d %q", res.StatusCode, cuerpo)
	}
	if res.Header.Get("Access-Control-Allow-Origin") != "http://tauri.localhost" {
		t.Fatal("falta la cabecera CORS")
	}
	if res.Header.Get("Set-Cookie") != "" {
		t.Fatal("no debe pasar cookies")
	}
	res, _ = pedir("OPTIONS", "/api/roms", map[string]string{"Origin": "tauri://localhost", "Access-Control-Request-Headers": "authorization,x-conector-clave"})
	if res.StatusCode != 204 || !strings.Contains(res.Header.Get("Access-Control-Allow-Headers"), "x-conector-clave") {
		t.Fatalf("preflight: %d %v", res.StatusCode, res.Header)
	}
}
