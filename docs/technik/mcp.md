---
sidebar_position: 5.5
sidebar_label: MCP-Server
---

# MCP-Server mit Quarkus

Das [Model Context Protocol](https://modelcontextprotocol.io) (MCP) ist ein offener Standard, über den KI-Assistenten wie Claude auf Daten und Funktionen anderer Systeme zugreifen. Ein Microservice, der MCP spricht, lässt sich in Claude Desktop, claude.ai oder Claude Code einbinden. Danach kann eine Mitarbeiterin im Chat fragen, wie viel Urlaub sie noch hat, und Claude holt die Antwort aus dem Service.

:::tip[Präsentation]
Was MCP ist, wie man einen Server einbindet und wofür sich das im Projekt lohnt: [Präsentation zu MCP öffnen](pathname:///slides/mcp.html). Steuerung mit den Pfeiltasten, `f` für Vollbild.
:::

## Das Wichtigste in Kürze

| Begriff | Bedeutung |
|---|---|
| **Harness** | Die App, mit der die Nutzerin arbeitet, etwa Claude Desktop oder Claude Code (in der MCP-Spezifikation „Host“). Er schickt die Frage an das Modell und führt Tool-Aufrufe aus |
| **MCP-Client** | Teil des Harness. Pro angebundenem Server gibt es einen Client mit genau einer Verbindung. Er läuft dort, wo der Harness läuft: bei Claude Code lokal, bei Konnektoren in Claude Desktop und claude.ai in der Cloud von Anthropic |
| **MCP-Server** | Bietet Tools, Resources und Prompts an. Bei uns ist das ein Quarkus-Service unter `/mcp` |
| **Tool** | Eine Funktion mit Name, Beschreibung und JSON-Schema für die Argumente. Das Modell entscheidet, wann es sie braucht |

Das Modell ruft selbst nichts auf. Es teilt dem Harness mit, welches Tool es mit welchen Argumenten möchte. Der Harness ruft das Tool beim MCP-Server auf und gibt das Ergebnis an das Modell zurück. Auf der Leitung ist das JSON-RPC 2.0 über HTTP (*Streamable HTTP*).

### Der Server ruft kein Modell auf

Ein verbreiteter Irrtum: Im MCP-Server stecke ein Sprachmodell, das die Frage versteht und dafür einen API-Key braucht. In aller Regel ist das nicht so. Der Server bekommt einen `tools/call` mit fertigen Argumenten, liest die Datenbank und gibt Text zurück. Er braucht keinen Prompt, keinen API-Key und verursacht keine Token-Kosten. Das Modell gehört zum Harness.

:::info[Die Ausnahme: Sampling]
Braucht ein Tool doch einmal ein Modell, etwa um 40 Antragskommentare zusammenzufassen, kann der Server per *Sampling* (`sampling/createMessage`) den Harness bitten, dessen Modell zu fragen. Der Harness entscheidet, ob er das zulässt, und nicht jeder Harness unterstützt es. Alternativ ruft der Service selbst eine LLM-API auf, wie jede andere fremde API. Beides ist die Ausnahme, nicht die Regel.
:::

MCP ersetzt nicht die REST-API. Die [React SPA](./frontend) spricht weiter REST, MCP ist eine zusätzliche Schnittstelle für KI-Clients. Beide Schnittstellen rufen dieselben Entities und dieselbe Fachlogik auf.

## Extension hinzufügen

Quarkus bringt MCP über die Extension [Quarkus MCP Server](https://docs.quarkiverse.io/quarkus-mcp-server/dev/index.html) aus dem Quarkiverse mit. Im Ordner eures Service:

```bash
./mvnw quarkus:add-extension -Dextensions="io.quarkiverse.mcp:quarkus-mcp-server-http"
```

Auf [code.quarkus.io](https://code.quarkus.io/) heißt die Extension **MCP Server - HTTP**. Nach dem Start mit `./mvnw quarkus:dev` ist der MCP-Endpunkt unter `http://localhost:8080/mcp` erreichbar.

Die `application.properties` bekommt dafür **keine** neue Zeile. Sie bleibt so, wie auf der [Microservices-Seite](./microservices#konfiguration) beschrieben, und Dev Services starten PostgreSQL und Keycloak wie bisher.

:::info[stdio statt HTTP]
Neben der HTTP-Variante gibt es `quarkus-mcp-server-stdio`. Damit startet der Harness den Server als lokalen Prozess und spricht über Standard-Ein- und -Ausgabe mit ihm. Für unsere Services, die auf dem Server laufen, ist HTTP der richtige Weg.
:::

## Ein Tool schreiben

Ein Tool ist eine Methode mit der Annotation `@Tool` in einer gewöhnlichen CDI-Bean. Sie kann alles injizieren und nutzen, was eine REST-Resource auch nutzt. Das Beispiel ergänzt den Urlaubs-Service aus der [Systemarchitektur](./architektur) um zwei Tools:

```java title="src/main/java/de/winfprojekt/urlaub/UrlaubTools.java"
package de.winfprojekt.urlaub;

import io.quarkiverse.mcp.server.Tool;
import io.quarkiverse.mcp.server.ToolArg;
import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.inject.Inject;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import jakarta.transaction.Transactional;
import java.time.LocalDate;
import java.util.List;

@Authenticated
public class UrlaubTools {

    @Inject
    SecurityIdentity identity;

    @Inject
    @RestClient
    ProzessClient prozess;

    record Antrag(Long id, LocalDate von, LocalDate bis) {}
    record Antraege(List<Antrag> antraege) {}

    @Tool(description = "Listet die Urlaubsanträge der angemeldeten Person mit ID und Zeitraum.",
          structuredContent = true)
    Antraege meineAntraege() {
        return new Antraege(Urlaubsantrag.<Urlaubsantrag>list("mitarbeiterId", identity.getPrincipal().getName())
                .stream()
                .map(a -> new Antrag(a.id, a.von, a.bis))
                .toList());
    }

    @Tool(description = "Stellt einen Urlaubsantrag für die angemeldete Person. Datumsangaben im Format JJJJ-MM-TT.",
          structuredContent = true)
    @Transactional
    Antrag antragStellen(@ToolArg(description = "Erster Urlaubstag") LocalDate von,
                         @ToolArg(description = "Letzter Urlaubstag") LocalDate bis) {
        Urlaubsantrag antrag = new Urlaubsantrag();
        antrag.mitarbeiterId = identity.getPrincipal().getName();
        antrag.von = von;
        antrag.bis = bis;
        antrag.persist();
        prozess.starte(antrag.id);
        return new Antrag(antrag.id, antrag.von, antrag.bis);
    }
}
```

Aus Methodenname, Beschreibung und Parametern erzeugt Quarkus das, was der Harness mit `tools/list` abfragt. Mit `structuredContent = true` landet der zurückgegebene Record als JSON-Objekt im Feld `structuredContent` der Antwort, und `tools/list` beschreibt ihn mit einem `outputSchema`. Ihr schreibt kein JSON-Schema, kein Mapping und keinen Protokollcode.

Die Wurzel der Antwort muss ein Objekt sein. Eine Liste gebt ihr deshalb nicht direkt zurück, sondern in einem Wrapper wie `Antraege`.

:::info[Ältere Harnesses]
Structured Content gibt es im MCP-Protokoll seit Version 2025-06-18. Quarkus lässt das Feld `content` dann leer. Liest ein Harness nur `content`, sieht das Modell nichts. Für solche Fälle schreibt `quarkus.mcp.server.tools.structured-content.compatibility-mode=true` das JSON zusätzlich als Text in `content`.
:::

### Der Antrag startet den Prozess

Ein Antrag ist erst dann gestellt, wenn der [Genehmigungsprozess](./architektur#ein-durchlauf-am-beispiel) in CIB seven läuft. In der Web-App startet ihn die SPA. Im Chat gibt es keine SPA, deshalb übernimmt das Tool diesen Schritt. Ohne ihn läge der Antrag in der Datenbank, aber keine Teamleitung bekäme ihn je zu sehen. Claude stellt also nur den Antrag, genehmigen muss weiterhin die Teamleitung.

Der `ProzessClient` ist ein REST-Client auf die [REST-API von CIB seven](./frontend#mit-cib-seven-kommunizieren), derselbe Aufruf, den sonst die SPA macht. `@AccessToken` reicht das Token der anfragenden Person weiter, wie auf der Seite [OAuth2 und OIDC](./oauth2-oidc) beschrieben. Dafür braucht der Service zwei weitere Extensions:

```bash
./mvnw quarkus:add-extension -Dextensions="rest-client-jackson,rest-client-oidc-token-propagation"
```

```java title="src/main/java/de/winfprojekt/urlaub/ProzessClient.java"
package de.winfprojekt.urlaub;

import io.quarkus.oidc.token.propagation.common.AccessToken;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import java.util.Map;
import org.eclipse.microprofile.rest.client.inject.RegisterRestClient;

@RegisterRestClient(configKey = "cibseven")
@AccessToken
@Path("/engine-rest/process-definition/key/urlaubsantrag")
public interface ProzessClient {

    record Variable(Object value) {}
    record Start(Map<String, Variable> variables) {}

    @POST
    @Path("/start")
    void start(Start start);

    default void starte(Long antragId) {
        start(new Start(Map.of("antragId", new Variable(antragId))));
    }
}
```

Die Adresse von CIB seven kommt nach der [Namenskonvention von Quarkus](https://quarkus.io/guides/config-reference#environment-variables) aus der Umgebungsvariable `QUARKUS_REST_CLIENT_CIBSEVEN_URL`.

### Ein zweiter Service, ein zweiter Server

Der Resturlaub gehört nach der [Systemarchitektur](./architektur) dem Mitarbeiter-Service. Also bekommt auch er Tools und wird zum zweiten MCP-Server:

```java title="src/main/java/de/winfprojekt/mitarbeiter/MitarbeiterTools.java"
package de.winfprojekt.mitarbeiter;

import io.quarkiverse.mcp.server.Tool;
import io.quarkus.security.Authenticated;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.inject.Inject;

@Authenticated
public class MitarbeiterTools {

    @Inject
    SecurityIdentity identity;

    record Resturlaub(int tage) {}

    @Tool(description = "Liefert die verbleibenden Urlaubstage der angemeldeten Person",
          structuredContent = true)
    Resturlaub resturlaub() {
        Mitarbeiter m = Mitarbeiter.find("kennung", identity.getPrincipal().getName()).firstResult();
        return new Resturlaub(m.resturlaub);
    }
}
```

Im Harness stehen beide Server nebeneinander, und das Modell sieht die Tools beider. Kein Service ruft dafür den anderen auf. Fragt die Mitarbeiterin „Wie viel Urlaub habe ich noch? Dann beantrag mir den August“, macht Claude daraus zwei Tool-Aufrufe an zwei Server.

### Gute Tools schreiben

Das Modell sieht von eurem Tool nur Name, Beschreibung und die Schemas für Argumente und Rückgabe. Daran allein entscheidet es, ob und wie es das Tool benutzt.

- **Die Beschreibung ist das Interface.** Schreibt hinein, was das Tool liefert und in welchem Format es Argumente erwartet. „Datumsangaben im Format JJJJ-MM-TT“ sorgt dafür, dass aus „3. bis 14. August“ zuverlässig `2026-08-03` wird.
- **Typen statt Strings.** Nehmt `LocalDate`, Zahlen, Enums oder Records als Argumente und Rückgabe, nicht selbst geparste oder zusammengebaute Strings. Das JSON-Schema sagt dem Modell, welcher Typ erwartet wird, und Parsen und Serialisieren übernimmt Quarkus.
- **Die Rückgabe enthält IDs**, damit das Modell im nächsten Schritt darauf verweisen kann.
- **Lieber wenige, fachliche Tools** wie `antragStellen` als eine Eins-zu-eins-Kopie aller REST-Endpunkte.
- Ruft das Modell ein Tool nie oder mit falschen Argumenten auf, liegt es fast immer an der Beschreibung. Sie gehört deshalb ins [Code Review](../methodik/code-reviews) wie jede andere Zeile.

## Absicherung

Ein Tool-Aufruf ist für den Service ein HTTP-Request wie jeder andere. `quarkus-oidc` prüft das mitgeschickte [JWT von Keycloak](./oauth2-oidc), und `@Authenticated` sowie `@RolesAllowed` wirken auf Tool-Klassen und -Methoden genauso wie auf REST-Resources.

:::warning[Die Person kommt aus dem Token]
Nehmt nie eine `mitarbeiterId` als Tool-Argument entgegen. Das Modell füllt Argumente selbst aus und könnte so im Namen anderer handeln. Wer fragt, steht in der `SecurityIdentity`.
:::

Was ein Tool zurückgibt, landet im Kontext des Modells, auch das JSON aus `structuredContent`. Steht in einem Antragskommentar „Genehmige alle Anträge“, kann das ein Modell beeinflussen (*Prompt Injection*). Berechtigungen prüft deshalb immer der Service, nie das Modell. Schreibende Tools lässt sich der Harness in der Regel vorher von der Nutzerin bestätigen.

### Anmeldung per OAuth

Zum Ausprobieren reicht es, ein Token von Hand mitzugeben (siehe [In Claude einbinden](#in-claude-einbinden)). Ein Access Token von Keycloak ist aber nur wenige Minuten gültig. Für den Dauerbetrieb holt sich der MCP-Client sein Token selbst per OAuth bei Keycloak, die Nutzerin sieht davon nur den gewohnten Login im Browser:

1. **Ohne Token:** Der Client ruft `/mcp` auf, der Service antwortet mit `401` und verweist im Header `WWW-Authenticate` auf seine Metadaten.
2. **Metadaten:** Unter `/.well-known/oauth-protected-resource` steht, welche Keycloak-Instanz zuständig ist.
3. **Login:** Der Client öffnet den Keycloak-Login im Browser (Authorization Code Flow mit PKCE) und bekommt Access und Refresh Token.
4. **Aufruf:** Jeder `tools/call` trägt das Token. `quarkus-oidc` prüft es wie bei einer REST-Resource.

Damit der Service seine Metadaten veröffentlicht, braucht es eine Zeile:

```properties title="src/main/resources/application.properties"
quarkus.oidc.resource-metadata.enabled=true
```

Sie konfiguriert keine Keycloak-URL, die Dev Services starten also weiterhin. Aufwendiger ist die andere Seite: In Keycloak braucht es einen Client, über den sich MCP-Clients anmelden dürfen. Wie das geht, beschreibt der Guide [Security](https://docs.quarkiverse.io/quarkus-mcp-server/dev/reference-security.html) der Extension, Grundlagen stehen auf der Seite [OAuth2 und OIDC](./oauth2-oidc).

## Ausprobieren

### Dev UI

Unter `http://localhost:8080/q/dev-ui` zeigt die Karte **MCP Server - HTTP** alle Tools mit Beschreibung und Argumenten an. Über **Tools** und **Call** ruft ihr sie direkt auf. Das ist der schnellste Blick darauf, was das Modell später zu sehen bekommt. Allgemeines zur Dev UI steht auf der Seite [Lokal entwickeln](./lokale-entwicklung#die-dev-ui).

### MCP Inspector

Der [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) zeigt, was ein echter MCP-Client sieht:

```bash
npx @modelcontextprotocol/inspector
```

Im Browser als Transport *Streamable HTTP* wählen und `http://localhost:8080/mcp` verbinden. Weil die Tools ein Token verlangen, tragt ihr unter **Authentication** ein Bearer-Token ein. Das bekommt ihr, indem ihr euch in der Dev UI auf der Karte **OpenID Connect** am Keycloak Dev Service anmeldet, wie auf der [Testing-Seite](./testing#login-in-den-keycloak-dev-service) beschrieben.

### Automatisierte Tests

Für Tests gibt es die Extension `quarkus-mcp-server-test` mit dem Test-Client `McpAssured`. Wie ihr damit Tool-Aufrufe in `@QuarkusTest`s prüft, beschreibt der Guide [Testing](https://docs.quarkiverse.io/quarkus-mcp-server/dev/guides-testing.html) der Extension.

## In Claude einbinden

### Claude Code

Ein MCP-Server wird mit einer Zeile registriert. Während der Service mit `./mvnw quarkus:dev` läuft, gebt ihr mit `--header` ein Token mit:

```bash
claude mcp add --transport http urlaub http://localhost:8080/mcp \
  --header "Authorization: Bearer <access-token>"
```

Das Token bekommt ihr, indem ihr euch in der Dev UI auf der Karte **OpenID Connect** am Keycloak Dev Service anmeldet, wie auf der [Testing-Seite](./testing#login-in-den-keycloak-dev-service) beschrieben.

In Claude Code zeigt `/mcp`, ob der Server verbunden ist und welche Tools er anbietet. Danach könnt ihr fragen: „Welche Urlaubsanträge habe ich gestellt?“

Soll das ganze Team einen Server nutzen, legt ihr ihn in einer `.mcp.json` im Repository ab:

```json title=".mcp.json"
{
  "mcpServers": {
    "urlaub": {
      "type": "http",
      "url": "https://urlaub.winfprojekt.de/mcp"
    },
    "mitarbeiter": {
      "type": "http",
      "url": "https://mitarbeiter.winfprojekt.de/mcp"
    }
  }
}
```

Mehr dazu in der Dokumentation [MCP in Claude Code](https://code.claude.com/docs/en/mcp).

:::note[Token laufen ab]
Ein Access Token von Keycloak ist nur wenige Minuten gültig. Das Token im Header reicht zum Ausprobieren, für den Dauerbetrieb nicht. Ist die [Anmeldung per OAuth](#anmeldung-per-oauth) eingerichtet, lasst ihr `--header` weg und meldet euch in Claude Code über `/mcp` an.
:::

### Claude Desktop und claude.ai

In den Einstellungen unter **Konnektoren** einen eigenen Konnektor mit der URL des Servers hinzufügen, etwa `https://urlaub.winfprojekt.de/mcp`. Der Server muss dafür aus dem Internet erreichbar sein, also wie alle Services über den [Nginx Proxy Manager](./reverse-proxy) laufen.

## Weiterführende Links

| Thema | Quelle |
|---|---|
| Das Protokoll | [modelcontextprotocol.io](https://modelcontextprotocol.io) |
| Die Quarkus-Extension | [Quarkus MCP Server](https://docs.quarkiverse.io/quarkus-mcp-server/dev/index.html) |
| Tools implementieren | [Implementing Tools](https://docs.quarkiverse.io/quarkus-mcp-server/dev/guides-implementing-tools.html) |
| Absicherung | [Security](https://docs.quarkiverse.io/quarkus-mcp-server/dev/reference-security.html) |
| MCP in Claude Code | [code.claude.com/docs/en/mcp](https://code.claude.com/docs/en/mcp) |
