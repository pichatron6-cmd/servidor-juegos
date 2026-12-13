// Conector de El Baúl: lleva las peticiones de la app al servidor de la
// biblioteca por la red privada de Tailscale, sin que el amigo tenga que
// instalar Tailscale.
//
// La app lo arranca a su lado. El conector abre un puerto local (127.0.0.1,
// puerto libre) y reenvía todo lo que llega a http://<servidor>:<puerto> por
// Tailscale (tsnet). Solo acepta peticiones que traen la cabecera
// X-Conector-Clave con la clave que le pasa la app, para que ninguna web ni otro
// programa del equipo pueda usarlo.
//
// Modos:
//
//	biblioteca-conector --estado DIR --servidor servidor:80 [--clave-ts tskey-auth-...] [--nombre biblio-luis]
//	biblioteca-conector --directo http://192.168.1.10     (sin Tailscale: red de casa o pruebas)
//
// La clave local va en la variable de entorno BIBLIO_CLAVE_LOCAL. Por la salida
// estándar escribe una línea JSON por evento: {"evento":"listo","puerto":1234},
// {"evento":"estado","mensaje":"..."} o {"evento":"error","mensaje":"..."}.
// Cuando se cierra su entrada estándar (la app se ha cerrado), termina.
package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"time"

	"tailscale.com/tsnet"
)

const cabeceraClave = "X-Conector-Clave"

var salida = struct {
	sync.Mutex
	enc *json.Encoder
}{enc: json.NewEncoder(os.Stdout)}

func evento(tipo string, campos map[string]any) {
	if campos == nil {
		campos = map[string]any{}
	}
	campos["evento"] = tipo
	salida.Lock()
	defer salida.Unlock()
	_ = salida.enc.Encode(campos)
}

func fallar(err error) {
	evento("error", map[string]any{"mensaje": err.Error()})
	os.Exit(1)
}

// Orígenes de la ventana de la app (Windows, Linux/macOS y desarrollo).
func origenPermitido(o string) bool {
	switch o {
	case "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
		"http://localhost:1420", "http://127.0.0.1:1420":
		return true
	}
	return false
}

type marcador func(ctx context.Context, network, addr string) (net.Conn, error)

// nuevoProxy crea el manejador HTTP local: comprueba la clave, responde a CORS
// y reenvía el resto al servidor con el marcador dado.
func nuevoProxy(destino *url.URL, marcar marcador, clave string) http.Handler {
	transporte := &http.Transport{
		DialContext:           marcar,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       90 * time.Second,
		ResponseHeaderTimeout: 10 * time.Minute, // RomM tarda al montar un ZIP grande
	}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(destino)
			r.Out.Host = destino.Host
			r.Out.Header.Del(cabeceraClave)
			r.Out.Header.Del("Origin")
			r.Out.Header.Del("Referer")
		},
		Transport:     transporte,
		FlushInterval: -1,
		ModifyResponse: func(res *http.Response) error {
			// Las cookies de sesión de RomM no hacen falta: la app usa el token.
			res.Header.Del("Set-Cookie")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			log.Printf("[proxy] %s %s: %v", r.Method, r.URL.Path, err)
			w.Header().Set("Content-Type", "application/json")
			// Para que la app distinga "no hay nadie en esa dirección" de un 502 del servidor
			w.Header().Set("X-Conector-Error", "1")
			w.WriteHeader(http.StatusBadGateway)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "No se llega al servidor: " + err.Error()})
		},
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" {
			if !origenPermitido(o) {
				http.Error(w, "origen no permitido", http.StatusForbidden)
				return
			}
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", o)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Expose-Headers", "Content-Length, Content-Disposition, Content-Type")
			if r.Method == http.MethodOptions {
				h.Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
				h.Set("Access-Control-Allow-Headers", r.Header.Get("Access-Control-Request-Headers"))
				h.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get(cabeceraClave)), []byte(clave)) != 1 {
			http.Error(w, "falta la clave del conector", http.StatusUnauthorized)
			return
		}
		if r.URL.Path == "/__conector/salud" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"ok":true}`)
			return
		}
		proxy.ServeHTTP(w, r)
	})
}

func main() {
	estado := flag.String("estado", "", "carpeta donde Tailscale guarda la identidad de este equipo")
	servidor := flag.String("servidor", "", "servidor y puerto dentro de Tailscale, p. ej. servidor:80")
	claveTS := flag.String("clave-ts", "", "clave de Tailscale de la invitación (solo la primera vez)")
	nombre := flag.String("nombre", "baul", "nombre de este equipo en Tailscale")
	directo := flag.String("directo", "", "URL del servidor sin Tailscale (red de casa o pruebas)")
	flag.Parse()
	log.SetOutput(os.Stderr)
	log.SetFlags(log.Ltime)

	clave := os.Getenv("BIBLIO_CLAVE_LOCAL")
	if len(clave) < 16 {
		fallar(errors.New("falta BIBLIO_CLAVE_LOCAL (mínimo 16 caracteres)"))
	}

	ctx, cancelar := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancelar()
	// Si la app se cierra, su extremo de la tubería se cierra y terminamos.
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		cancelar()
	}()

	var (
		destino *url.URL
		marcar  marcador
		err     error
	)

	if *directo != "" {
		destino, err = url.Parse(*directo)
		if err != nil || destino.Host == "" {
			fallar(fmt.Errorf("URL no válida: %q", *directo))
		}
		marcar = (&net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second}).DialContext
	} else {
		if *estado == "" || *servidor == "" {
			fallar(errors.New("faltan --estado y --servidor (o --directo)"))
		}
		destino = &url.URL{Scheme: "http", Host: *servidor}
		ts := &tsnet.Server{
			Dir:      *estado,
			Hostname: *nombre,
			AuthKey:  *claveTS,
			Logf:     func(string, ...any) {}, // muy hablador; los errores llegan por Up
			UserLogf: func(f string, a ...any) { log.Printf("[tailscale] "+f, a...) },
		}
		defer ts.Close()
		evento("estado", map[string]any{"mensaje": "Conectando con la red privada…"})
		ctxUp, fin := context.WithTimeout(ctx, 90*time.Second)
		st, err := ts.Up(ctxUp)
		fin()
		if err != nil {
			msg := err.Error()
			if strings.Contains(msg, "invalid key") || strings.Contains(msg, "not valid") {
				msg = "La invitación ya se usó o ha caducado. Pide un código nuevo."
			} else if errors.Is(err, context.DeadlineExceeded) {
				msg = "No se pudo conectar con Tailscale en 90 segundos. Revisa tu conexión a internet."
			}
			fallar(errors.New(msg))
		}
		ip := ""
		if len(st.TailscaleIPs) > 0 {
			ip = st.TailscaleIPs[0].String()
		}
		evento("estado", map[string]any{"mensaje": "Conectado a la red privada", "ip": ip})
		marcar = ts.Dial
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fallar(err)
	}
	srv := &http.Server{
		Handler:           nuevoProxy(destino, marcar, clave),
		ReadHeaderTimeout: 30 * time.Second,
	}
	go func() {
		<-ctx.Done()
		c, f := context.WithTimeout(context.Background(), 3*time.Second)
		defer f()
		_ = srv.Shutdown(c)
	}()
	evento("listo", map[string]any{"puerto": ln.Addr().(*net.TCPAddr).Port, "destino": destino.String()})
	if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		fallar(err)
	}
}
