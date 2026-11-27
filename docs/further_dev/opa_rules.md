Für taflux eignet sich der Open Policy Agent (OPA) hervorragend, 
um Berechtigungen direkt auf den Metadaten des YAML-Frontmatters 
durchzusetzen. [1, 2]

Eine OPA kompatible Regelumsetzung kann die Attribute aus dem 
Sidecar YAML File direkt als input-Daten gegen die Benutzerattribute 
validieren (Attribute-Based Access Control / ABAC). [3, 4]

Hier werden exemplarisch OPA-Regeln eine fiktive Metadaten-Struktur präsentiert.

------------------------------

## 1. Struktur der Eingabedaten (JSON-Payload für OPA)
Wenn ein Benutzer ein Dokument im System aufruft oder bearbeiten möchte, 
sendet dein Backend eine Anfrage an OPA bzw. Opa-kompatiblen Dienst (Facade). 

Die Eingabe (input) teilt sich in die Attribute des Benutzers und die 
OKF-Metadaten des Dokuments auf:

```json
{
  "user": {
    "id": "mitarbeiter_123",
    "roles": [
      "developer",
      "project_lead"
    ],
    "clearance": "intern",
    "department": "R&D"
  },
  "action": "read",
  "document": {
    "path": "/projekte/apollo/security-guideline.md",
    "frontmatter": {
      "type": "guideline",
      "title": "Security Guideline Apollo",
      "classification": "vertraulich",
      "binding": "verbindlich",
      "tags": [
        "security",
        "R&D",
        "cloud"
      ],
      "relations": [
        "/projekte/apollo/base-policy.md"
      ]
    }
  }
}
```

------------------------------
## 2. OPA-Regeln in Rego
Die Rego-Policy wertet die drei Dimensionen (Klassifizierung, Verbindlichkeit, Typ) 
sowie dynamische Faktoren (Tags/Relationen) aus.

Eine Typescript implementierung könnte so aussehen:


#### 1. Die Typdefinitionen (Interfaces)
Input-Objekt (um Typsicherheit zu garantieren):

```typescript
export type Classification = 'öffentlich' | 'intern' | 'vertraulich' | 'streng_geheim';
export type Binding = 'informativ' | 'empfohlen' | 'verbindlich';
export type DocType = 'tutorial' | 'guideline' | 'policy';
export type Action = 'read' | 'write';

export interface AuthorizationInput {
    action: Action;
    user: {
        clearance: Classification;
        department: string;
        roles: string[];
    };
    document: {
        frontmatter: {
            classification: Classification;
            binding: Binding;
            type: DocType;
            tags: string[];
        };
    };
}
```

#### 2. Der Policy-Evaluator (Die Logik)

```typescript
// 1. PRÜFUNG: Klassifizierung (Vertraulichkeitsstufe)
const CLEARANCE_LEVEL: Record<Classification, number> = {
    'öffentlich': 1,
    'intern': 2,
    'vertraulich': 3,
    'streng_geheim': 4
};

function isClassificationAllowed(input: AuthorizationInput): boolean {
    const docLevel = CLEARANCE_LEVEL[input.document.frontmatter.classification];
    const userLevel = CLEARANCE_LEVEL[input.user.clearance];

    // Regel 1: Hierarchische Freigabe
    if (userLevel >= docLevel) return true;

    // Regel 2 (Sonderregelung): Vertraulich + Abteilungs-Tag + Read
    const hasDeptTag = input.document.frontmatter.tags.includes(input.user.department);
    if (
        input.document.frontmatter.classification === 'vertraulich' &&
        hasDeptTag &&
        input.action === 'read'
    ) {
        return true;
    }

    return false;
}


// 2. PRÜFUNG: Verbindlichkeit
function isBindingModificationAllowed(input: AuthorizationInput): boolean {
    // Regel 1: Nicht verbindlich darf jeder bearbeiten/lesen
    if (input.document.frontmatter.binding !== 'verbindlich') return true;

    // Regel 2: Verbindlich + Lesen darf jeder
    if (input.document.frontmatter.binding === 'verbindlich' && input.action === 'read') return true;

    // Regel 3: Verbindlich + Schreiben erfordert legal oder management
    const allowedRoles = ['management', 'legal'];
    const hasRole = input.user.roles.some(role => allowedRoles.includes(role));
    if (
        input.document.frontmatter.binding === 'verbindlich' &&
        input.action === 'write' &&
        hasRole
    ) {
        return true;
    }

    return false;
}

// 3. PRÜFUNG: Dokumententypen & Aktionen
function isTypeActionAllowed(input: AuthorizationInput): boolean {
    const type = input.document.frontmatter.type;

    // Tutorials
    if (type === 'tutorial') return true;

    // Guidelines
    if (type === 'guideline' && input.action === 'read') return true;
    if (type === 'guideline' && input.action === 'write' && input.user.roles.includes('project_lead')) return true;

    // Policies
    if (type === 'policy' && input.action === 'read') return true;
    if (type === 'policy' && input.action === 'write' && input.user.roles.includes('legal')) return true;

    return false;
}

// HAUPTREGEL (default allow = false wird durch das Standard-return abgedeckt)
export function isAllowed(input: AuthorizationInput): boolean {
    return (
        actionAllowed(input) && // Falls du action_allowed noch implementierst, hier einfügen
        isClassificationAllowed(input) &&
        isBindingModificationAllowed(input) &&
        isTypeActionAllowed(input)
    );
}

// Helper für den Fall, dass action_allowed im Rego-Code noch definiert wird
function actionAllowed(input: AuthorizationInput): boolean {
    return true;
}
```

------------------------------

## 3. Fortgeschrittene Szenarien mit OKF-Metadaten

Da OKF stark auf Relationen (Wissensgraphen) und Verzeichnisse aufbaut, 
lassen sich mittels OPA noch mächtigere Regeln abbilden: [5, 6]

## Vererbung über Relationen (relations)
ACHTUNG: Diese Komplexität ist nicht handhabbar, gleiches gilt für 
bundle-übergreifendes. NICHT IMPLEMENTIEREN!

## Referenzen
- [1] [https://cloud.google.com](https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing)
- [2] [https://www.heise.de](https://www.heise.de/news/Open-Knowledge-Format-KI-Wissen-als-Markdown-Dateien-11332215.html)
- [3] [https://medium.com](https://medium.com/@tahirbalarabe2/what-is-open-knowledge-format-okf-270b20791802)
- [4] [https://www.youtube.com](https://www.youtube.com/watch?v=_BD2zq3R4lg&vl=de&t=29)
- [5] [https://www.gitbook.com](https://www.gitbook.com/blog/what-is-okf-open-knowledge-format)
- [6] [https://medium.com](https://medium.com/@rajeshbagwe19/a-simple-guide-to-open-knowledge-format-05580848f136)
