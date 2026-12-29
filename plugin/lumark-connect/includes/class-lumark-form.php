<?php
if (!defined('ABSPATH')) exit;

/** Formulario público de prospectos: se dibuja en el sitio y su servidor lo entrega al CRM. */
final class Lumark_Connect_Form {
    public const OPTION = 'lumark_connect_form';
    public const ID = 'contacto-principal';
    private const ACTION = 'lumark_lead';
    private const VISITOR_LIMIT = 8;
    private const VISITOR_WINDOW = 10 * MINUTE_IN_SECONDS;

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('lumark_lead_form', [$this, 'shortcode']);
        add_action('wp_ajax_' . self::ACTION, [$this, 'submit']);
        add_action('wp_ajax_nopriv_' . self::ACTION, [$this, 'submit']);
    }

    public static function config(): array {
        return array_merge([
            'name' => __('Formulario de contacto principal', 'lumark-connect'),
            'title' => __('Encuentra tu próxima propiedad', 'lumark-connect'),
            'connection' => '',
            'assignee' => '',
            'email' => true,
            'interest' => true,
            'privacy' => true,
            'detail' => true,
        ], (array) get_option(self::OPTION, []));
    }

    /** @param array $input Datos sin barras de escape. */
    public static function save(array $input, string $connectionId): void {
        $text = static fn(string $key, int $max) => mb_substr(sanitize_text_field((string) ($input[$key] ?? '')), 0, $max);
        $defaults = ['name' => __('Formulario de contacto', 'lumark-connect'), 'title' => __('Déjanos tus datos', 'lumark-connect')];
        update_option(self::OPTION, [
            'name' => $text('name', 80) ?: $defaults['name'],
            'title' => $text('title', 120) ?: $defaults['title'],
            'connection' => Lumark_Connect_Permissions::connection($connectionId) ? $connectionId : '',
            'assignee' => $text('assignee', 255),
            'email' => !empty($input['email']),
            'interest' => !empty($input['interest']),
            'privacy' => !empty($input['privacy']),
            'detail' => !empty($input['detail']),
        ]);
    }

    /** El CRM decide si recibe solicitudes; el sitio puede apagarlas, no encenderlas. */
    public static function accepts(string $connectionId): bool {
        $connection = Lumark_Connect_Permissions::connection($connectionId);
        return $connection !== null
            && ($connection['connection_status'] ?? '') === 'connected'
            && Lumark_Connect_Permissions::can('lead.create', $connectionId);
    }

    /** CRM que recibe las solicitudes que no son de una propiedad concreta. */
    public static function default_connection(): string {
        $configured = (string) self::config()['connection'];
        if ($configured !== '' && self::accepts($configured)) return $configured;
        foreach (array_keys(Lumark_Connect_Permissions::connections()) as $id) {
            if (self::accepts((string) $id)) return (string) $id;
        }
        return '';
    }

    public function shortcode(): string {
        Lumark_Connect_Shortcodes::assets();
        if (self::default_connection() === '') {
            return current_user_can('manage_options')
                ? '<p class="lumark-error">' . esc_html__('Este formulario todavía no puede enviar datos. En el CRM abre Ajustes → Conexiones → WordPress Panel CRM, activa «Recibir datos desde WordPress» en este sitio y después sincroniza el plugin. Este aviso solo lo ven los administradores.', 'lumark-connect') . '</p>'
                : self::whatsapp();
        }
        return '<div class="lumark-catalog lumark-catalog--form" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">' . self::render() . '</div>';
    }

    /** Bloque de contacto de una ficha. Vacío si el sitio no lo tiene activado. */
    public static function for_property(array $property): string {
        return self::config()['detail'] && self::accepts((string) ($property['__lumark_connection_id'] ?? '')) ? self::render($property) : '';
    }

    private static function token(array $item): string {
        return (string) ($item['id'] ?? '') . '--' . (string) ($item['__lumark_connection_id'] ?? '');
    }

    /**
     * No lleva nonce a propósito: las páginas públicas suelen estar en caché y un
     * nonce vencido rechazaría a clientes reales. No hay sesión que proteger; contra
     * el abuso están el campo trampa y los límites por visitante y por sitio.
     */
    public static function render(?array $property = null, bool $preview = false): string {
        $config = self::config();
        $uid = wp_unique_id('lumark-form-');
        $field = static fn(string $label, string $control, string $toggle = '') =>
            '<label class="lumark-form__field"' . $toggle . '><span>' . esc_html($label) . '</span>' . $control . '</label>';
        // En la vista previa van todos los campos y el interruptor muestra u oculta cada uno.
        $toggle = static fn(string $key) => $preview ? ' data-wppc-preview="' . $key . '"' . ($config[$key] ? '' : ' hidden') : '';

        $html = $preview
            ? '<div class="lumark-form" inert>'
            : '<form class="lumark-form" data-lumark-form action="' . esc_url(admin_url('admin-ajax.php', 'relative')) . '" method="post"><input type="hidden" name="action" value="' . self::ACTION . '">';
        $html .= '<h2 class="lumark-form__title"' . ($preview ? ' data-wppc-preview-title' : '') . '>' . esc_html($property ? __('Solicita información', 'lumark-connect') : (string) $config['title']) . '</h2>'
            . '<p class="lumark-form__lead">' . esc_html($property
                ? sprintf(__('Te contactamos para resolver tus dudas sobre %s.', 'lumark-connect'), (string) ($property['name'] ?? ''))
                : __('Déjanos tus datos y te contactaremos a la brevedad.', 'lumark-connect')) . '</p>'
            . $field(__('Nombre completo', 'lumark-connect'), '<input name="name" required minlength="2" maxlength="120" autocomplete="name" placeholder="' . esc_attr__('Tu nombre', 'lumark-connect') . '">')
            . $field(__('Teléfono con código de país', 'lumark-connect'), '<input name="phone" type="tel" required maxlength="40" autocomplete="tel" placeholder="+52 664 123 4567">');
        if ($config['email'] || $preview) {
            $html .= $field(__('Correo electrónico (opcional)', 'lumark-connect'), '<input name="email" type="email" maxlength="255" autocomplete="email" placeholder="tu@correo.com">', $toggle('email'));
        }
        if ($property) {
            $html .= '<input type="hidden" name="property" value="' . esc_attr(self::token($property)) . '">';
        } elseif ($config['interest'] || $preview) {
            $options = '<option value="">' . esc_html__('Aún no lo decido', 'lumark-connect') . '</option>';
            foreach (array_slice(Lumark_Connect_Sync::items(), 0, 200) as $item) {
                if (!self::accepts((string) ($item['__lumark_connection_id'] ?? '')) && !$preview) continue;
                $options .= '<option value="' . esc_attr(self::token($item)) . '">' . esc_html((string) ($item['name'] ?? '')) . '</option>';
            }
            $html .= $field(__('Propiedad de interés', 'lumark-connect'), '<select name="property">' . $options . '</select>', $toggle('interest'));
        }
        $html .= $field(__('¿Cómo podemos ayudarte?', 'lumark-connect'), '<textarea name="message" rows="3" maxlength="2000" placeholder="' . esc_attr__('Cuéntanos brevemente qué estás buscando…', 'lumark-connect') . '"></textarea>');
        if (!$preview) {
            $html .= '<div class="lumark-form__trap" aria-hidden="true"><label>' . esc_html__('Deja este campo vacío', 'lumark-connect') . '<input name="lumark_hp" tabindex="-1" autocomplete="off"></label></div>';
        }
        if ($config['privacy'] || $preview) {
            $url = get_privacy_policy_url();
            $notice = $url !== ''
                ? '<a href="' . esc_url($url) . '" target="_blank" rel="noopener">' . esc_html__('aviso de privacidad', 'lumark-connect') . '</a>'
                : esc_html__('aviso de privacidad', 'lumark-connect');
            $html .= '<label class="lumark-form__consent"' . $toggle('privacy') . '><input type="checkbox" name="consent" value="1" required><span>'
                . sprintf(esc_html__('He leído y acepto el %s.', 'lumark-connect'), $notice) . '</span></label>';
        }
        $html .= '<button class="lumark-button lumark-button--primary" type="submit">' . esc_html__('Quiero recibir información', 'lumark-connect') . '</button>'
            . '<div class="lumark-form__status" id="' . esc_attr($uid) . '" role="status" aria-live="polite" tabindex="-1"></div>';
        return $html . ($preview ? '</div>' : '</form>');
    }

    public function submit(): void {
        $input = wp_unslash($_POST);
        $text = static fn(string $key) => is_scalar($input[$key] ?? null) ? sanitize_text_field((string) $input[$key]) : '';
        // Ni al bot se le dice «enviado»: si un autollenado cayó en la trampa, la persona debe saberlo.
        if ($text('lumark_hp') !== '') self::fail(__('No pudimos validar tu solicitud. Recarga la página e inténtalo de nuevo.', 'lumark-connect'));

        $name = $text('name');
        $phone = $text('phone');
        $config = self::config();
        if (mb_strlen($name) < 2) self::fail(__('Escribe tu nombre completo.', 'lumark-connect'));
        if (!preg_match('/^\d{10,15}$/', (string) preg_replace('/\D+/', '', $phone))) self::fail(__('Escribe un teléfono de 10 dígitos o con código de país.', 'lumark-connect'));
        $email = $text('email');
        if ($email !== '' && !is_email($email)) self::fail(__('Revisa tu correo electrónico.', 'lumark-connect'));
        if ($config['privacy'] && $text('consent') === '') self::fail(__('Acepta el aviso de privacidad para continuar.', 'lumark-connect'));

        [$propertyId, $connectionId] = array_pad(explode('--', $text('property'), 2), 2, '');
        $property = $propertyId !== '' ? Lumark_Connect_Sync::find($propertyId, sanitize_key($connectionId)) : null;
        $connectionId = $property ? (string) ($property['__lumark_connection_id'] ?? '') : '';
        if (!self::accepts($connectionId)) $connectionId = self::default_connection();
        if ($connectionId === '') self::fail(__('Por ahora no podemos recibir solicitudes desde este formulario.', 'lumark-connect'), true);

        $visitor = 'lumark_lead_' . md5((string) ($_SERVER['REMOTE_ADDR'] ?? '') . wp_salt('nonce'));
        $sent = (int) get_transient($visitor);
        if ($sent >= self::VISITOR_LIMIT) self::fail(__('Ya recibimos varias solicitudes. Espera unos minutos e inténtalo de nuevo.', 'lumark-connect'), true);
        set_transient($visitor, $sent + 1, self::VISITOR_WINDOW);

        $connection = Lumark_Connect_Client::connection_settings($connectionId);
        $result = Lumark_Connect_Client::post(
            (string) ($connection['endpoints']['leads'] ?? '/api/connect/v1/leads'),
            [
                'name' => mb_substr($name, 0, 120),
                'phone' => $phone,
                'email' => $email,
                'propertyId' => $property && $connectionId === ($property['__lumark_connection_id'] ?? '') ? (string) $property['id'] : null,
                'message' => is_scalar($input['message'] ?? null) ? mb_substr(sanitize_textarea_field((string) $input['message']), 0, 2000) : '',
                // El asesor pertenece al CRM donde se configuró el formulario.
                'assignedUserId' => $connectionId === $config['connection'] ? (string) $config['assignee'] : '',
                'formName' => mb_substr((string) $config['name'], 0, 80),
                'consent' => $config['privacy'],
                'tracking' => self::tracking($input['origen'] ?? null),
            ],
            (string) $connection['crm_base_url'],
            ['X-API-Key' => (string) $connection['api_key']]
        );
        if (!$result['ok']) {
            // Solo los errores de captura los puede corregir quien llena el formulario.
            self::fail(in_array($result['status'], [422, 429], true) && $result['message'] !== ''
                ? $result['message']
                : __('No pudimos enviar tu solicitud. Tus datos siguen aquí: inténtalo de nuevo en un momento.', 'lumark-connect'), $result['status'] !== 422);
        }
        wp_send_json_success(['message' => __('¡Gracias! Recibimos tu solicitud y te contactaremos pronto.', 'lumark-connect')]);
    }

    /** De qué campaña llegó la visita. Solo las claves conocidas; un dato raro se ignora y la solicitud entra igual. */
    private static function tracking($raw): ?array {
        $seen = is_string($raw) && strlen($raw) <= 8192 ? json_decode($raw, true) : null;
        if (!is_array($seen)) return null;
        $clean = [];
        foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'click_id', 'click_id_type', 'path'] as $key) {
            if (is_string($seen[$key] ?? null) && $seen[$key] !== '') $clean[$key] = mb_substr(sanitize_text_field($seen[$key]), 0, 255);
        }
        return $clean ?: null;
    }

    /** Responde 200, como las acciones de WordPress: varios hostings cambian el cuerpo de un 5xx por su propia página. */
    private static function fail(string $message, bool $offerWhatsapp = false): never {
        wp_send_json_error(['message' => $message, 'whatsapp' => $offerWhatsapp ? Lumark_Connect_Render::whatsapp_url() : '']);
        exit;
    }

    private static function whatsapp(): string {
        $url = Lumark_Connect_Render::whatsapp_url();
        return $url === '' ? '' : '<p class="lumark-catalog lumark-catalog--form" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '"><a class="lumark-button lumark-button--primary" target="_blank" rel="noopener" href="' . esc_url($url) . '">'
            . esc_html__('Escríbenos por WhatsApp', 'lumark-connect') . '</a></p>';
    }
}
