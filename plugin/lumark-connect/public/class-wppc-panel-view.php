<?php
if (!defined('ABSPATH')) exit;

/** Dibuja el panel CRM con los datos que devolvió el CRM para la clave del usuario. */
final class Wppc_Panel_View {
    private const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    private const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

    private array $panel;
    private array $user;
    private array $integration;
    private DateTimeZone $timezone;
    private bool $admin;
    private string $brand;
    private bool $writes;
    /** @var array<string,string> Ventanas de alta que usa este panel. */
    private array $dialogs = [];

    /** @param array $body Respuesta de /api/connect/v1/panel. */
    public function __construct(private array $body, private int $wpUserId, private string $notice = '') {
        $this->panel = (array) ($body['panel'] ?? []);
        $this->user = (array) ($body['user'] ?? []);
        $this->integration = (array) ($body['integration'] ?? []);
        $this->admin = ($this->user['scope'] ?? 'advisor') === 'admin';
        $this->brand = self::text($this->panel, 'brand', 'CRM');
        $this->writes = in_array('panel.write', (array) ($this->integration['permissions'] ?? []), true);
        try {
            $this->timezone = new DateTimeZone(self::text($this->panel, 'timezone', wp_timezone_string()));
        } catch (Exception $error) {
            $this->timezone = wp_timezone();
        }
    }

    public function render(string $view = 'inicio'): string {
        $views = $this->views();
        if (!isset($views[$view])) $view = 'inicio';
        $nav = '';
        $sections = '';
        foreach ($views as $key => $item) {
            if (isset($item['caption'])) $nav .= '<p class="wppc-nav-caption">' . esc_html($item['caption']) . '</p>';
            $active = $key === $view;
            $nav .= sprintf(
                '<button class="wppc-nav-item%s" type="button" data-wppc-view="%s"%s><span class="wppc-nav-icon" aria-hidden="true">%s</span><span>%s</span>%s</button>',
                $active ? ' wppc-active' : '', esc_attr($key), $active ? ' aria-current="page"' : '',
                esc_html($item['icon']), esc_html($item['label']),
                isset($item['count']) ? '<span class="wppc-nav-count">' . esc_html(self::number($item['count'])) . '</span>' : ''
            );
            $sections .= sprintf('<section class="wppc-view" data-wppc-section="%s"%s>%s</section>',
                esc_attr($key), $active ? '' : ' hidden', $item['html']);
        }
        $name = self::text($this->user, 'name', self::text($this->user, 'email'));
        $footer = '<div class="wppc-sidebar-bottom"><div class="wppc-user-row"><span class="wppc-avatar">' . esc_html(self::initials($name)) . '</span><span><strong>'
            . esc_html($name) . '</strong><small>' . esc_html($this->admin ? __('Administrador del CRM', 'wordpress-panel-crm') : __('Asesor del CRM', 'wordpress-panel-crm')) . '</small></span></div></div>';
        return self::frame($this->brand, self::text($this->integration, 'name'), $nav, $views[$view]['label'], $this->notice . $sections, $footer, implode('', $this->dialogs));
    }

    /** Pantalla para quien todavía no vincula su clave: el mismo marco, solo con el acceso. */
    public static function login(int $wpUserId, string $notice = '', string $reason = ''): string {
        $nav = '<button class="wppc-nav-item wppc-active" type="button" aria-current="page"><span class="wppc-nav-icon" aria-hidden="true">⌁</span><span>'
            . esc_html__('Conexión CRM', 'wordpress-panel-crm') . '</span></button>';
        $form = '<form method="post" class="wppc-login-form">'
            . wp_nonce_field('wppc_panel_' . $wpUserId, 'wppc_nonce', true, false)
            . '<input type="hidden" name="wppc_action" value="connect"><label>' . esc_html__('Clave de acceso del CRM', 'wordpress-panel-crm')
            . '<input name="wppc_panel_key" type="text" required autocomplete="off" placeholder="lmkp1.…"></label>'
            . '<button class="wppc-button wppc-button-primary" type="submit">' . esc_html__('Vincular clave', 'wordpress-panel-crm') . '</button></form>';
        $content = self::heading(__('WORDPRESS CONNECT', 'wordpress-panel-crm'), __('Conexión CRM', 'wordpress-panel-crm'),
                $reason !== '' ? $reason : __('Vincula tu clave personal para ver tu panel.', 'wordpress-panel-crm'))
            . self::card(__('Acceso individual al CRM', 'wordpress-panel-crm'), __('La clave determina qué datos aparecen en el panel.', 'wordpress-panel-crm'),
                '<p class="wppc-login-description">' . esc_html__('En el CRM abre Ajustes → Conexiones → WordPress Panel CRM, genera tu clave personal y pégala aquí. Los asesores ven sus datos y los administradores toda la organización. WordPress nunca recibe ni guarda contraseñas del CRM.', 'wordpress-panel-crm') . '</p>'
                . $form . '<p class="wppc-login-feedback">' . esc_html__('La clave se cifra y se guarda solo en tu usuario de WordPress.', 'wordpress-panel-crm') . '</p>', '', 'wppc-login-panel');
        return self::frame('CRM', get_bloginfo('name'), $nav, __('Conexión CRM', 'wordpress-panel-crm'), $notice . $content);
    }

    private static function frame(string $brand, string $site, string $nav, string $current, string $content, string $footer = '', string $dialogs = ''): string {
        return '<div class="wppc-app alignwide" data-wppc-app data-wppc-ajax="' . esc_url(admin_url('admin-ajax.php', 'relative')) . '"><div class="wppc-app-frame">'
            . '<aside class="wppc-sidebar" data-wppc-sidebar><div class="wppc-brand"><span class="wppc-brand-symbol">' . esc_html(self::initials($brand, 1)) . '</span>'
            . '<span class="wppc-brand-text"><strong>' . esc_html($brand) . '</strong><small>CRM · WORDPRESS CONNECT</small></span></div>'
            . '<div class="wppc-workspace"><span class="wppc-workspace-mark">' . esc_html(self::initials($site, 1)) . '</span><span><small>'
            . esc_html__('SITIO CONECTADO', 'wordpress-panel-crm') . '</small><strong>' . esc_html($site) . '</strong></span></div>'
            . '<nav class="wppc-main-nav" aria-label="' . esc_attr__('Navegación del panel', 'wordpress-panel-crm') . '">' . $nav . '</nav>' . $footer . '</aside>'
            . '<div class="wppc-main-area"><div class="wppc-topbar"><button class="wppc-mobile-menu" type="button" data-wppc-menu aria-label="'
            . esc_attr__('Abrir menú', 'wordpress-panel-crm') . '">☰</button><div class="wppc-crumb"><span>WordPress Connect</span><b>/</b><strong data-wppc-crumb>'
            . esc_html($current) . '</strong></div></div><div class="wppc-content-wrap">' . $content . '</div></div></div>' . $dialogs . '</div>';
    }

    private function views(): array {
        $views = ['inicio' => ['caption' => __('PANEL', 'wordpress-panel-crm'), 'icon' => '◫', 'label' => __('Resumen', 'wordpress-panel-crm'), 'html' => $this->summary()]];
        foreach ([
            'leads' => ['prospectos', '♙', __('Prospectos', 'wordpress-panel-crm')],
            'inventory' => ['inventario', '◇', __('Inventario', 'wordpress-panel-crm')],
            'work' => ['tareas', '☷', __('Proyectos y tareas', 'wordpress-panel-crm')],
            'commercial' => ['comercial', '⇄', __('Ofertas y contratos', 'wordpress-panel-crm')],
            'finance' => ['finanzas', '$', __('Finanzas', 'wordpress-panel-crm')],
        ] as $source => [$key, $icon, $label]) {
            // El CRM omite las vistas que este usuario no puede consultar.
            if (!is_array($this->panel[$source] ?? null)) continue;
            $views[$key] = ['icon' => $icon, 'label' => $label, 'html' => $this->$source($this->panel[$source])];
        }
        if (isset($views['prospectos'])) $views['prospectos']['count'] = (int) ($this->panel['leads']['total'] ?? 0);
        if ($this->admin && current_user_can('manage_options')) {
            $views['formularios'] = ['caption' => __('HERRAMIENTAS', 'wordpress-panel-crm'), 'icon' => '▤', 'label' => __('Formularios', 'wordpress-panel-crm'), 'html' => $this->forms()];
        }
        $views['conexiones'] = (isset($views['formularios']) ? [] : ['caption' => __('HERRAMIENTAS', 'wordpress-panel-crm')]) + ['icon' => '⌁', 'label' => __('Conexión CRM', 'wordpress-panel-crm'), 'html' => $this->connection()];
        return $views;
    }

    private function summary(): string {
        $data = (array) ($this->panel['dashboard'] ?? []);
        $metrics = (array) ($this->body['metrics'] ?? []);
        $agent = (array) ($this->body['agent'] ?? []);
        $now = new DateTimeImmutable('now', $this->timezone);
        $hour = (int) $now->format('G');
        $greeting = $hour < 12 ? __('Buenos días', 'wordpress-panel-crm') : ($hour < 19 ? __('Buenas tardes', 'wordpress-panel-crm') : __('Buenas noches', 'wordpress-panel-crm'));
        $overdue = (int) ($this->panel['work']['overdue'] ?? 0);

        $tags = [
            $this->admin ? __('Administrador · Todos los datos', 'wordpress-panel-crm') : __('Asesor · Mis datos', 'wordpress-panel-crm'),
            sprintf(_n('%s conversación en 24 h', '%s conversaciones en 24 h', (int) ($data['conversations24h'] ?? 0), 'wordpress-panel-crm'), self::number($data['conversations24h'] ?? 0)),
        ];
        if (isset($this->panel['work'])) {
            $tags[] = $overdue ? sprintf(_n('%s tarea vencida', '%s tareas vencidas', $overdue, 'wordpress-panel-crm'), self::number($overdue)) : __('Sin tareas vencidas', 'wordpress-panel-crm');
        }
        $tagHtml = '<div class="wppc-summary-tags"><span>' . implode('</span><span>', array_map('esc_html', $tags)) . '</span></div>';
        $out = self::heading(
            self::DAYS[(int) $now->format('w')] . ', ' . $now->format('j') . ' de ' . self::MONTHS[(int) $now->format('n') - 1],
            $greeting . ', ' . self::text($this->user, 'name'),
            sprintf(__('%1$s respuestas del agente y %2$s del equipo en las últimas 24 h.', 'wordpress-panel-crm'), self::number($data['agentReplies24h'] ?? 0), self::number($data['teamReplies24h'] ?? 0)),
            isset($this->panel['leads']) ? $this->create_button('lead') : '',
            $tagHtml
        );

        $cards = [
            [__('Respuestas del agente (24 h)', 'wordpress-panel-crm'), self::number($data['agentReplies24h'] ?? 0), sprintf(__('%s del equipo', 'wordpress-panel-crm'), self::number($data['teamReplies24h'] ?? 0)), '✦'],
            [__('Prospectos nuevos', 'wordpress-panel-crm'), self::number($metrics['newLeads'] ?? 0), __('Últimos 30 días', 'wordpress-panel-crm'), '♙'],
            [__('Cotizaciones enviadas', 'wordpress-panel-crm'), self::number($metrics['quotes'] ?? 0), __('Últimos 30 días', 'wordpress-panel-crm'), '▣'],
        ];
        if ($this->admin) {
            $income = (int) ($data['incomeCount'] ?? 0);
            $cards[] = [__('Ingresos registrados', 'wordpress-panel-crm'), self::money($metrics['incomeCents'] ?? 0),
                sprintf(__('Egresos %1$s · Neto %2$s · %3$s', 'wordpress-panel-crm'), self::money($metrics['expenseCents'] ?? 0), self::money($metrics['netCents'] ?? 0),
                    sprintf(_n('%s ingreso', '%s ingresos', $income, 'wordpress-panel-crm'), self::number($income))), '$'];
        }
        $out .= self::metrics($cards);

        $appointments = '';
        foreach ((array) ($data['appointments'] ?? []) as $row) {
            $row = (array) $row;
            $people = array_filter([
                self::text($row, 'contactName'),
                self::text($row, 'assigneeName') !== '' ? sprintf(__('Responsable: %s', 'wordpress-panel-crm'), $row['assigneeName']) : '',
                self::text($row, 'location'),
            ]);
            $notes = self::text($row, 'notes');
            $status = self::text($row, 'status');
            $appointments .= '<div class="wppc-appointment-row"><span class="wppc-appointment-icon" aria-hidden="true">▦</span><div class="wppc-appointment-copy"><strong>'
                . esc_html(self::text($row, 'title')) . ' ' . self::pill(self::label($status), $status === 'cancelada' ? 'danger' : 'neutral') . '</strong><small>'
                . esc_html($this->date(self::text($row, 'scheduledAt'), true) . ' · ' . self::label(self::text($row, 'activityType', 'cita'))) . '</small>'
                . ($people ? '<small>' . esc_html(implode(' · ', $people)) . '</small>' : '')
                . ($notes !== '' ? '<small>' . esc_html(wp_trim_words($notes, 40)) . '</small>' : '') . '</div></div>';
        }
        $out .= self::card(__('Historial de citas', 'wordpress-panel-crm'), __('Fechas, contacto, responsable y detalles de cada cita', 'wordpress-panel-crm'),
            ($appointments !== '' ? $appointments : self::nothing(__('No hay citas registradas.', 'wordpress-panel-crm')))
            . '<div class="wppc-appointment-summary"><div><span>' . esc_html__('Pendientes de atender', 'wordpress-panel-crm') . '</span><strong>' . esc_html(self::number($data['pendingAppointments'] ?? 0))
            . '</strong></div><div><span>' . esc_html__('Próximas citas', 'wordpress-panel-crm') . '</span><strong>' . esc_html(self::number($data['upcomingAppointments'] ?? 0)) . '</strong></div></div>',
            $this->crm_link('/bookings', __('Agenda ↗', 'wordpress-panel-crm')));

        $activity = '';
        foreach ((array) ($data['activity'] ?? []) as $row) {
            $row = (array) $row;
            $icon = ['cotizacion' => '▤', 'agente' => '✦'][self::text($row, 'kind')] ?? '⇄';
            $activity .= '<div class="wppc-activity-row"><span class="wppc-activity-icon" aria-hidden="true">' . $icon . '</span><div><strong>' . esc_html(self::text($row, 'title')) . '</strong><small>'
                . esc_html(self::text($row, 'detail')) . '</small></div><time>' . esc_html(self::ago(self::text($row, 'at'))) . '</time></div>';
        }
        $out .= '<div class="wppc-dashboard-grid' . (isset($this->panel['work']) ? '' : ' wppc-dashboard-single') . '">'
            . self::card(__('Actividad reciente', 'wordpress-panel-crm'), __('Cotizaciones, etapas y respuestas del agente', 'wordpress-panel-crm'),
                $activity !== '' ? $activity : self::nothing(__('Sin actividad reciente.', 'wordpress-panel-crm')), $this->crm_link('/inbox', __('Bandeja ↗', 'wordpress-panel-crm')));
        if (isset($this->panel['work'])) {
            $tasks = array_slice((array) ($this->panel['work']['tasks'] ?? []), 0, 6);
            $out .= self::card(__('Tareas programadas', 'wordpress-panel-crm'), __('Tareas pendientes del módulo de Trabajo', 'wordpress-panel-crm'),
                $tasks ? implode('', array_map(fn($task) => $this->task_row((array) $task), $tasks)) : self::nothing(__('No tienes tareas pendientes.', 'wordpress-panel-crm')),
                '<button class="wppc-text-link" type="button" data-wppc-go="tareas">' . esc_html__('Ver tareas', 'wordpress-panel-crm') . '</button>');
        }
        $out .= '</div>';

        $last = self::text($agent, 'lastReplyAt');
        $out .= self::card(__('Agente de IA', 'wordpress-panel-crm'), __('Estado y actividad reciente', 'wordpress-panel-crm'),
            '<div class="wppc-agent-identity"><span class="wppc-agent-icon" aria-hidden="true">♙</span><div><strong>' . esc_html(self::text($agent, 'name', __('Agente sin configurar', 'wordpress-panel-crm'))) . '</strong><small>'
            . esc_html($last !== '' ? sprintf(__('Última respuesta %s', 'wordpress-panel-crm'), self::ago($last)) : __('Sin respuestas registradas', 'wordpress-panel-crm')) . '</small></div>'
            . self::pill(empty($agent['enabled']) ? __('Apagado', 'wordpress-panel-crm') : __('Activo', 'wordpress-panel-crm'), empty($agent['enabled']) ? 'neutral' : 'available') . '</div>'
            . self::stats('wppc-agent-metrics', [
                [__('Conversaciones (24 h)', 'wordpress-panel-crm'), self::number($data['conversations24h'] ?? 0)],
                [__('Traspasos (24 h)', 'wordpress-panel-crm'), self::number($data['handoffs24h'] ?? 0)],
                [__('Respuestas IA (24 h)', 'wordpress-panel-crm'), self::number($data['agentReplies24h'] ?? 0)],
                [__('Canales apagados', 'wordpress-panel-crm'), self::number(count((array) ($agent['disabledChannels'] ?? [])))],
            ])
            . ($this->admin ? $this->crm_link('/agent', __('Configurar agente ↗', 'wordpress-panel-crm'), 'wppc-agent-link') : ''));
        return $out;
    }

    private function leads(array $data): string {
        $items = array_map(static fn($row) => (array) $row, (array) ($data['items'] ?? []));
        $total = (int) ($data['total'] ?? 0);
        $out = self::heading(__('CRM · CONTACTOS', 'wordpress-panel-crm'), __('Prospectos', 'wordpress-panel-crm'),
            $this->admin ? __('Consulta los prospectos de toda la organización.', 'wordpress-panel-crm') : __('Consulta los prospectos asignados a tu cuenta del CRM.', 'wordpress-panel-crm'),
            $this->create_button('lead'));
        $rows = '';
        foreach ($items as $row) {
            $name = self::text($row, 'name');
            $stage = self::text($row, 'stage');
            $advisor = self::text($row, 'advisor', __('Sin asignar', 'wordpress-panel-crm'));
            $phone = self::text($row, 'phone', '—');
            $interest = self::text($row, 'interest', '—');
            $tone = ['won' => 'available', 'lost' => 'danger'][self::text($row, 'stageKind')] ?? ((int) ($row['stagePosition'] ?? 0) === 0 ? 'neutral' : 'attention');
            $rows .= sprintf('<tr data-wppc-item data-search="%s" data-stage="%s" data-advisor="%s">', esc_attr("$name $phone $interest $advisor"), esc_attr($stage), esc_attr($advisor))
                . '<td><input type="checkbox" data-wppc-check aria-label="' . esc_attr(sprintf(__('Seleccionar a %s', 'wordpress-panel-crm'), $name)) . '"></td>'
                . '<td><div class="wppc-person-cell"><span class="wppc-avatar">' . esc_html(self::initials($name)) . '</span><span class="wppc-person-info"><strong data-wppc-csv>' . esc_html($name) . '</strong><small>'
                . esc_html($this->date(self::text($row, 'createdAt'))) . '</small></span></div></td>'
                . '<td class="wppc-muted-cell" data-wppc-csv>' . esc_html($phone) . '</td><td data-wppc-csv>' . esc_html($interest) . '</td><td data-wppc-csv>' . esc_html(self::text($row, 'origin', '—')) . '</td>'
                . '<td data-wppc-csv>' . esc_html($advisor) . '</td><td data-wppc-csv>' . self::pill($stage, $tone) . '</td><td>'
                . $this->crm_link('/contacts?contact=' . rawurlencode(self::text($row, 'contactId')), '↗', 'wppc-row-more', sprintf(__('Abrir a %s en el CRM', 'wordpress-panel-crm'), $name)) . '</td></tr>';
        }
        $head = '<th><input type="checkbox" data-wppc-check-all aria-label="' . esc_attr__('Seleccionar todos', 'wordpress-panel-crm') . '"></th>';
        foreach ([__('Prospecto', 'wordpress-panel-crm'), __('Contacto', 'wordpress-panel-crm'), __('Interés', 'wordpress-panel-crm'), __('Origen', 'wordpress-panel-crm'), __('Asesor', 'wordpress-panel-crm'), __('Etapa', 'wordpress-panel-crm')] as $label) {
            $head .= '<th data-wppc-csv-head>' . esc_html($label) . '</th>';
        }
        $toolbar = self::search(__('Buscar prospecto o propiedad…', 'wordpress-panel-crm')) . self::select('stage', __('Todas las etapas', 'wordpress-panel-crm'), array_column($items, 'stage'))
            . ($this->admin ? self::select('advisor', __('Todos los asesores', 'wordpress-panel-crm'), array_map(static fn($row) => self::text($row, 'advisor', __('Sin asignar', 'wordpress-panel-crm')), $items)) : '')
            . '<button class="wppc-button wppc-button-outline" type="button" data-wppc-export="prospectos">↓ ' . esc_html__('Exportar', 'wordpress-panel-crm') . '</button>';
        $limited = $total > count($items) ? '<p class="wppc-empty">' . esc_html(sprintf(__('Aquí ves los %1$s más recientes de %2$s. El resto está en el CRM.', 'wordpress-panel-crm'), self::number(count($items)), self::number($total))) . '</p>' : '';
        return $out . self::listing($toolbar, '<article class="wppc-panel">' . self::table($head . '<th></th>', $rows)
            . self::empty_filter(__('No hay prospectos para mostrar.', 'wordpress-panel-crm'), !$items) . self::pager(__('prospectos', 'wordpress-panel-crm')) . $limited . '</article>', 25);
    }

    private function inventory(array $data): string {
        $items = array_map(static fn($row) => (array) $row, (array) ($data['items'] ?? []));
        $synced = Lumark_Connect_Sync::meta()['synced_at'];
        $out = self::heading(__('CRM · CATÁLOGO', 'wordpress-panel-crm'), __('Inventario', 'wordpress-panel-crm'),
            sprintf(_n('%s ficha disponible para tu cuenta del CRM.', '%s fichas disponibles para tu cuenta del CRM.', (int) ($data['total'] ?? 0), 'wordpress-panel-crm'), self::number($data['total'] ?? 0)),
            $synced ? '<span class="wppc-sync-label"><i></i> ' . esc_html(sprintf(__('Sitio sincronizado %s', 'wordpress-panel-crm'), self::ago(gmdate('c', $synced)))) . '</span>' : '');
        $cards = '';
        foreach ($items as $row) {
            $name = self::text($row, 'name');
            $status = self::text($row, 'status');
            $operation = self::text($row, 'operation');
            $kind = implode(' · ', array_filter([self::text($row, 'type', self::label(self::text($row, 'kind'))), $operation]));
            $image = self::text($row, 'image');
            $stats = array_filter([
                isset($row['bedrooms']) ? sprintf(__('⌂ %s rec.', 'wordpress-panel-crm'), $row['bedrooms']) : '',
                isset($row['bathrooms']) ? sprintf(__('♧ %s baños', 'wordpress-panel-crm'), $row['bathrooms']) : '',
                isset($row['areaM2']) ? sprintf('▱ %s m²', self::number($row['areaM2'])) : '',
            ]);
            $price = isset($row['priceCents']) ? self::money($row['priceCents'], 0) . ' <small>' . esc_html(self::text($row, 'currency', 'MXN')) . '</small>' : esc_html__('Precio a consultar', 'wordpress-panel-crm');
            $cards .= sprintf('<article class="wppc-property-card" data-wppc-item data-search="%s" data-operation="%s" data-status="%s">',
                    esc_attr($name . ' ' . $kind . ' ' . self::text($row, 'location')), esc_attr($operation), esc_attr(self::label($status)))
                . '<div class="wppc-property-image">' . ($image !== '' ? '<img src="' . esc_url($image) . '" alt="" loading="lazy">' : '<span aria-hidden="true">◇</span>')
                . (!empty($row['featured']) ? '<span class="wppc-property-tag">' . esc_html__('DESTACADA', 'wordpress-panel-crm') . '</span>' : '') . '</div>'
                . '<div class="wppc-property-info"><span class="wppc-property-type">' . esc_html($kind) . '</span><h3>' . esc_html($name) . '</h3><p>' . esc_html(self::text($row, 'location')) . '</p>'
                . '<div class="wppc-property-stats">' . ($stats ? '<span>' . implode('</span><span>', array_map('esc_html', $stats)) . '</span>' : '') . '</div>'
                . '<div class="wppc-property-bottom"><strong>' . $price . '</strong>' . self::pill(self::label($status), $status === 'disponible' ? 'available' : (in_array($status, ['apartado', 'reservado'], true) ? 'attention' : 'neutral')) . '</div></div></article>';
        }
        $toolbar = self::search(__('Buscar por propiedad o ubicación…', 'wordpress-panel-crm')) . self::select('operation', __('Todas las operaciones', 'wordpress-panel-crm'), array_column($items, 'operation'))
            . self::select('status', __('Todos los estados', 'wordpress-panel-crm'), array_map(static fn($row) => self::label(self::text($row, 'status')), $items));
        return $out . self::listing($toolbar, '<div class="wppc-property-grid">' . $cards . '</div>'
            . self::empty_filter(__('No hay fichas para mostrar.', 'wordpress-panel-crm'), !$items) . self::pager(__('fichas', 'wordpress-panel-crm')), 12);
    }

    private function work(array $data): string {
        $tasks = array_map(static fn($row) => (array) $row, (array) ($data['tasks'] ?? []));
        $overdue = (int) ($data['overdue'] ?? 0);
        $out = self::heading(__('CRM · OPERACIÓN', 'wordpress-panel-crm'), __('Proyectos y tareas', 'wordpress-panel-crm'),
            $this->admin ? __('Seguimiento operativo del equipo.', 'wordpress-panel-crm') : __('Tus tareas y proyectos asignados.', 'wordpress-panel-crm'), $this->create_button('task'));
        $out .= self::metrics([
            [__('Tareas abiertas', 'wordpress-panel-crm'), self::number($data['openTasks'] ?? 0), sprintf(__('Para hoy: %1$s · Vencidas: %2$s', 'wordpress-panel-crm'), self::number($data['dueToday'] ?? 0), self::number($overdue))],
            [__('Proyectos activos', 'wordpress-panel-crm'), self::number($data['activeProjects'] ?? 0), ''],
            [__('Completadas este mes', 'wordpress-panel-crm'), self::number($data['completedThisMonth'] ?? 0), ''],
        ], true);
        $rows = implode('', array_map(fn($task) => $this->task_row($task, true), $tasks));
        $filter = $this->admin ? self::select('advisor', __('Todos', 'wordpress-panel-crm'), array_map(static fn($task) => self::text($task, 'assignee', __('Sin asignar', 'wordpress-panel-crm')), $tasks)) : '';
        return $out . self::listing('', self::card(__('Tareas pendientes', 'wordpress-panel-crm'), __('Ordenadas por fecha de vencimiento', 'wordpress-panel-crm'),
            $rows . self::empty_filter(__('No hay tareas pendientes.', 'wordpress-panel-crm'), !$tasks) . self::pager(__('tareas', 'wordpress-panel-crm')), $filter), 15);
    }

    private function commercial(array $data): string {
        $offers = array_map(static fn($row) => (array) $row, (array) ($data['offers'] ?? []));
        $labels = ['negociacion' => __('En negociación', 'wordpress-panel-crm')];
        $out = self::heading(__('CRM · NEGOCIACIÓN', 'wordpress-panel-crm'), __('Ofertas y contratos', 'wordpress-panel-crm'), __('Consulta el avance de las negociaciones vinculadas a tu negocio.', 'wordpress-panel-crm'), $this->create_button('offer'));
        $out .= self::metrics([
            [__('Ofertas registradas', 'wordpress-panel-crm'), self::number($data['totalOffers'] ?? 0), ''],
            [__('En negociación', 'wordpress-panel-crm'), self::number($data['negotiating'] ?? 0), ''],
            [__('Contratos', 'wordpress-panel-crm'), self::number($data['contracts'] ?? 0), sprintf(_n('%s renta vigente', '%s rentas vigentes', (int) ($data['activeRentals'] ?? 0), 'wordpress-panel-crm'), self::number($data['activeRentals'] ?? 0))],
        ], true);
        $rows = '';
        foreach ($offers as $row) {
            $status = self::text($row, 'status');
            $label = $labels[$status] ?? self::label($status);
            $rows .= sprintf('<tr data-wppc-item data-status="%s"><td><strong>%s</strong></td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>',
                esc_attr($label), esc_html(self::text($row, 'code')), esc_html(self::text($row, 'contact')), esc_html(self::text($row, 'property')),
                esc_html(self::money($row['amountCents'] ?? 0, 0) . ' ' . self::text($row, 'currency', 'MXN')), self::pill($label, ['negociacion' => 'attention', 'aceptada' => 'available', 'rechazada' => 'danger'][$status] ?? 'neutral'),
                esc_html($this->date(self::text($row, 'updatedAt'), true)));
        }
        $head = '';
        foreach ([__('Folio', 'wordpress-panel-crm'), __('Prospecto', 'wordpress-panel-crm'), __('Propiedad', 'wordpress-panel-crm'), __('Oferta', 'wordpress-panel-crm'), __('Estado', 'wordpress-panel-crm'), __('Último cambio', 'wordpress-panel-crm')] as $label) $head .= '<th>' . esc_html($label) . '</th>';
        return $out . self::listing('', self::card(__('Actividad comercial', 'wordpress-panel-crm'), __('Negociaciones recientes', 'wordpress-panel-crm'),
            self::table($head, $rows) . self::empty_filter(__('No hay ofertas para mostrar.', 'wordpress-panel-crm'), !$offers) . self::pager(__('ofertas', 'wordpress-panel-crm')),
            self::select('status', __('Todas', 'wordpress-panel-crm'), array_map(static fn($row) => $labels[self::text($row, 'status')] ?? self::label(self::text($row, 'status')), $offers))), 15);
    }

    private function finance(array $data): string {
        $receivable = (int) ($data['receivableCents'] ?? 0);
        $overdue = (int) ($data['overdueCents'] ?? 0);
        $out = self::heading(__('CRM · FINANZAS', 'wordpress-panel-crm'), __('Finanzas', 'wordpress-panel-crm'), __('Resumen de cartera, pagos y créditos registrados en el CRM.', 'wordpress-panel-crm'), $this->crm_link('/balance', __('Abrir balance ↗', 'wordpress-panel-crm')));
        $out .= self::metrics([
            [__('Cartera pendiente', 'wordpress-panel-crm'), self::money($receivable), sprintf(_n('%s cuenta por cobrar', '%s cuentas por cobrar', (int) ($data['receivableCount'] ?? 0), 'wordpress-panel-crm'), self::number($data['receivableCount'] ?? 0))],
            [__('Vencido', 'wordpress-panel-crm'), self::money($overdue), sprintf(__('%s%% de la cartera', 'wordpress-panel-crm'), $receivable > 0 ? number_format($overdue * 100 / $receivable, 1) : '0')],
            [__('Cobrado este mes', 'wordpress-panel-crm'), self::money($data['collectedCents'] ?? 0), sprintf(_n('%1$s pago · Egresos %2$s', '%1$s pagos · Egresos %2$s', (int) ($data['collectedCount'] ?? 0), 'wordpress-panel-crm'), self::number($data['collectedCount'] ?? 0), self::money($data['expenseCents'] ?? 0))],
            [__('Créditos activos', 'wordpress-panel-crm'), self::number($data['activeDebts'] ?? 0), __('Deudas del negocio sin liquidar', 'wordpress-panel-crm')],
        ]);
        $months = array_map(static fn($row) => (array) $row, (array) ($data['months'] ?? []));
        $max = max(1, ...array_map(static fn($row) => max((int) ($row['collectedCents'] ?? 0), (int) ($row['pendingCents'] ?? 0)), $months ?: [[]]));
        $bars = '';
        foreach ($months as $row) {
            $label = ucfirst(substr(self::MONTHS[max(1, (int) substr(self::text($row, 'month'), 5, 2)) - 1], 0, 3));
            $bars .= '<div><span>' . esc_html($label) . '</span>';
            foreach (['collectedCents' => __('Cobrado', 'wordpress-panel-crm'), 'pendingCents' => __('Pendiente', 'wordpress-panel-crm')] as $key => $name) {
                $value = (int) ($row[$key] ?? 0);
                $title = "$name $label: " . self::money($value);
                $bars .= sprintf('<i style="height:%s%%" role="img" title="%s" aria-label="%s"></i>', esc_attr((string) max($value > 0 ? 2 : 0, (int) round($value * 100 / $max))), esc_attr($title), esc_attr($title));
            }
            $bars .= '</div>';
        }
        return $out . self::card(__('Actividad de cartera', 'wordpress-panel-crm'), __('Pagos recibidos y saldos que vencen en cada mes', 'wordpress-panel-crm'),
            '<div class="wppc-finance-bars">' . $bars . '</div><div class="wppc-chart-legend"><span><i></i> ' . esc_html__('Cobrado', 'wordpress-panel-crm') . '</span><span><i class="wppc-legend-amber"></i> ' . esc_html__('Pendiente', 'wordpress-panel-crm') . '</span></div>');
    }

    private function connection(): string {
        $granted = (array) ($this->integration['permissions'] ?? []);
        $meta = Lumark_Connect_Sync::meta();
        $next = wp_next_scheduled('lumark_connect_sync');
        $permissions = [
            [in_array('inventory.read', $granted, true), __('Publicar inventario en el sitio', 'wordpress-panel-crm')],
            [in_array('price.read', $granted, true) && in_array('photo.read', $granted, true), __('Publicar precios y fotos', 'wordpress-panel-crm')],
            [true, __('Consultar prospectos y métricas', 'wordpress-panel-crm')],
            [$this->admin, __('Consultar finanzas', 'wordpress-panel-crm')],
            [$this->writes, __('Crear prospectos, tareas y ofertas', 'wordpress-panel-crm')],
            [in_array('lead.create', $granted, true), __('Recibir el formulario de prospectos', 'wordpress-panel-crm')],
            [false, __('Editar o borrar registros (se hace en el CRM)', 'wordpress-panel-crm')],
        ];
        $grid = '';
        foreach ($permissions as [$allowed, $label]) $grid .= '<div><span class="' . ($allowed ? 'wppc-permission-check">✓' : 'wppc-permission-lock">▣') . '</span> ' . esc_html($label) . '</div>';
        $actions = (current_user_can('manage_options') ? $this->action('sync', __('Sincronizar ahora', 'wordpress-panel-crm')) : '')
            . $this->action('check', __('Probar conexión', 'wordpress-panel-crm')) . $this->action('disconnect', __('Desvincular mi clave', 'wordpress-panel-crm'));
        return self::heading(__('WORDPRESS CONNECT', 'wordpress-panel-crm'), __('Conexión CRM', 'wordpress-panel-crm'), __('Permisos y sesión individual del CRM.', 'wordpress-panel-crm'), self::pill(__('Conectado', 'wordpress-panel-crm'), 'available'))
            . '<article class="wppc-panel"><div class="wppc-connection-large"><span class="wppc-brand-symbol">' . esc_html(self::initials($this->brand, 1)) . '</span><span><strong>' . esc_html($this->brand) . '</strong><small>'
            . esc_html(self::text($this->integration, 'name') . ' · ' . self::text($this->user, 'email')) . '</small></span>' . self::pill($this->admin ? __('Administrador', 'wordpress-panel-crm') : __('Asesor', 'wordpress-panel-crm'), 'neutral') . '</div>'
            . '<div class="wppc-permission-grid">' . $grid . '</div>'
            . self::stats('wppc-integration-stats', [
                [__('Última sincronización', 'wordpress-panel-crm'), $meta['synced_at'] ? $this->date(gmdate('c', $meta['synced_at']), true) : __('Nunca', 'wordpress-panel-crm')],
                [__('Fichas publicadas en el sitio', 'wordpress-panel-crm'), self::number($meta['total'])],
                [__('Próxima sincronización', 'wordpress-panel-crm'), $next ? $this->date(gmdate('c', $next), true) : __('Sin programar', 'wordpress-panel-crm')],
                [__('Tu clave vence', 'wordpress-panel-crm'), $this->date(self::text($this->body, 'expiresAt'))],
            ]) . '<div class="wppc-connection-actions">' . $actions . '</div></article>';
    }

    private function action(string $action, string $label): string {
        return '<form method="post">' . wp_nonce_field('wppc_panel_' . $this->wpUserId, 'wppc_nonce', true, false)
            . '<input type="hidden" name="wppc_action" value="' . esc_attr($action) . '"><button class="wppc-button wppc-button-outline" type="submit">' . esc_html($label) . '</button></form>';
    }

    private function task_row(array $task, bool $filterable = false): string {
        $assignee = self::text($task, 'assignee', __('Sin asignar', 'wordpress-panel-crm'));
        $due = self::text($task, 'dueDate');
        $today = new DateTimeImmutable('now', $this->timezone);
        $tone = 'neutral';
        $label = self::label(self::text($task, 'status'));
        if ($due !== '') {
            $isToday = $due === $today->format('Y-m-d');
            $tone = $due < $today->format('Y-m-d') ? 'danger' : ($isToday ? 'attention' : 'available');
            $label = $tone === 'danger' ? __('Vencida', 'wordpress-panel-crm') : ($isToday ? __('Hoy', 'wordpress-panel-crm') : ($due === $today->modify('+1 day')->format('Y-m-d') ? __('Mañana', 'wordpress-panel-crm') : $label));
        }
        $priority = self::text($task, 'priority');
        $detail = array_filter([self::text($task, 'project'), $assignee, $due !== '' ? sprintf(__('Vence %s', 'wordpress-panel-crm'), self::day($due)) : '']);
        return '<div class="wppc-list-row"' . ($filterable ? ' data-wppc-item data-advisor="' . esc_attr($assignee) . '"' : '') . '><span class="wppc-task-check" aria-hidden="true"></span><div class="wppc-list-main"><strong>'
            . esc_html(self::text($task, 'title')) . '</strong><small>' . esc_html(implode(' · ', $detail)) . '</small></div>' . self::pill($label . ($priority !== '' ? ' · ' . $priority : ''), $tone) . '</div>';
    }

    private function crm_url(string $path): string {
        $base = self::text($this->panel, 'crmUrl');
        return $base === '' ? '' : $base . $path;
    }

    private function crm_link(string $path, string $label, string $class = '', string $aria = ''): string {
        $url = $this->crm_url($path);
        if ($url === '') return '';
        return sprintf('<a class="wppc-text-link %s" href="%s" target="_blank" rel="noopener"%s>%s</a>', esc_attr($class), esc_url($url), $aria !== '' ? ' aria-label="' . esc_attr($aria) . '"' : '', esc_html($label));
    }

    /** Botón de alta. Su ventana se dibuja una sola vez aunque el botón aparezca en varias vistas. */
    private function create_button(string $kind): string {
        [$label, $path] = [
            'lead' => [__('Nuevo prospecto', 'wordpress-panel-crm'), '/contacts'],
            'task' => [__('Nueva tarea', 'wordpress-panel-crm'), '/tareas'],
            'offer' => [__('Nueva oferta', 'wordpress-panel-crm'), '/ofertas'],
        ][$kind];
        $this->dialogs[$kind] ??= $this->writes ? $this->create_dialog($kind, $label) : $this->locked_dialog($kind, $label, $path);
        return '<button class="wppc-button wppc-button-primary" type="button" data-wppc-open="' . esc_attr($kind) . '"><span aria-hidden="true">＋</span> ' . esc_html($label) . '</button>';
    }

    private static function dialog(string $kind, string $title, string $intro, string $content): string {
        $id = 'wppc-dialog-' . $kind;
        return '<dialog class="wppc-dialog" data-wppc-dialog="' . esc_attr($kind) . '" aria-labelledby="' . esc_attr($id) . '"><div class="wppc-dialog-heading"><div><p class="wppc-eyebrow">'
            . esc_html__('CAPTURA EN EL CRM', 'wordpress-panel-crm') . '</p><h2 id="' . esc_attr($id) . '">' . esc_html($title) . '</h2></div><button class="wppc-dialog-close" type="button" data-wppc-close aria-label="'
            . esc_attr__('Cerrar', 'wordpress-panel-crm') . '">×</button></div><p class="wppc-dialog-intro">' . esc_html($intro) . '</p>' . $content . '</dialog>';
    }

    /** El CRM todavía no acepta altas de este sitio: se dice cómo activarlas en vez de fallar al enviar. */
    private function locked_dialog(string $kind, string $title, string $path): string {
        return self::dialog($kind, $title, $this->admin
            ? __('Para crear registros desde aquí, abre en el CRM Ajustes → Conexiones → WordPress Panel CRM y activa «Recibir datos desde WordPress» en este sitio. Después recarga esta página.', 'wordpress-panel-crm')
            : __('Un administrador debe activar «Recibir datos desde WordPress» en el CRM. Mientras tanto puedes capturarlo directamente en el CRM.', 'wordpress-panel-crm'),
            '<div class="wppc-dialog-actions">' . $this->crm_link($path, __('Capturar en el CRM ↗', 'wordpress-panel-crm'), 'wppc-button wppc-button-outline')
            . ($this->admin ? $this->crm_link('/settings/integrations', __('Abrir ajustes del CRM ↗', 'wordpress-panel-crm'), 'wppc-button wppc-button-primary') : '') . '</div>');
    }

    private function create_dialog(string $kind, string $title): string {
        $optional = __('Opcional', 'wordpress-panel-crm');
        $properties = array_map(static fn($row) => (array) $row, (array) ($this->panel['inventory']['items'] ?? []));
        $members = [];
        foreach ((array) ($this->panel['members'] ?? []) as $member) $members[self::text((array) $member, 'id')] = self::text((array) $member, 'name');
        $mine = sprintf(__('El registro se asignará a %s', 'wordpress-panel-crm'), self::text($this->user, 'name'));

        if ($kind === 'lead') {
            $options = [];
            foreach ($properties as $row) $options[self::text($row, 'id')] = self::text($row, 'name');
            $intro = $this->admin ? __('Entrará en la primera etapa de Prospectos.', 'wordpress-panel-crm') : $mine . __(' y entrará en la primera etapa de Prospectos.', 'wordpress-panel-crm');
            $fields = self::field(__('Nombre completo', 'wordpress-panel-crm'), '<input name="name" required minlength="2" maxlength="120" autocomplete="off" placeholder="Ej. Daniela López">')
                . self::field(__('Teléfono con código de país', 'wordpress-panel-crm'), '<input name="phone" type="tel" required maxlength="40" autocomplete="off" placeholder="+52 664 123 4567">')
                . self::field(__('Correo electrónico', 'wordpress-panel-crm'), '<input name="email" type="email" maxlength="255" autocomplete="off" placeholder="daniela@correo.com">', $optional)
                . ($options ? self::field(__('Propiedad de interés', 'wordpress-panel-crm'), self::options('propertyId', $options, __('Sin propiedad seleccionada', 'wordpress-panel-crm')), $optional) : '')
                . ($members ? self::field(__('Asignar a', 'wordpress-panel-crm'), self::options('assignedUserId', $members, __('Sin asignar', 'wordpress-panel-crm'))) : '')
                . self::field(__('Notas', 'wordpress-panel-crm'), '<textarea name="notes" rows="2" maxlength="2000"></textarea>', $optional);
            return self::dialog($kind, $title, $intro, $this->create_form($kind, $fields, __('Crear prospecto', 'wordpress-panel-crm')));
        }
        if ($kind === 'task') {
            $fields = self::field(__('Título', 'wordpress-panel-crm'), '<input name="title" required minlength="2" maxlength="255" autocomplete="off" placeholder="Ej. Llamar para confirmar visita">')
                . ($members ? self::field(__('Responsable', 'wordpress-panel-crm'), self::options('assigneeId', $members, __('Sin asignar', 'wordpress-panel-crm'))) : '')
                . '<div class="wppc-field-pair">' . self::field(__('Fecha límite', 'wordpress-panel-crm'), '<input name="dueDate" type="date">', $optional)
                . self::field(__('Prioridad', 'wordpress-panel-crm'), self::options('priority', ['media' => __('Media', 'wordpress-panel-crm'), 'alta' => __('Alta', 'wordpress-panel-crm'), 'baja' => __('Baja', 'wordpress-panel-crm')])) . '</div>'
                . self::field(__('Descripción', 'wordpress-panel-crm'), '<textarea name="description" rows="3" maxlength="4000"></textarea>', $optional);
            return self::dialog($kind, $title, $this->admin ? __('Aparecerá en las tareas pendientes del CRM.', 'wordpress-panel-crm') : $mine . '.', $this->create_form($kind, $fields, __('Crear tarea', 'wordpress-panel-crm')));
        }

        $contacts = [];
        foreach ((array) ($this->panel['leads']['items'] ?? []) as $row) {
            $row = (array) $row;
            $contacts[self::text($row, 'contactId')] = trim(self::text($row, 'name') . ' · ' . self::text($row, 'phone'), ' ·');
        }
        $priced = [];
        foreach ($properties as $row) {
            if (($row['kind'] ?? '') !== 'inmueble' || empty($row['priceCents'])) continue;
            $priced[self::text($row, 'id')] = self::text($row, 'name') . ' · ' . self::money($row['priceCents'], 0) . ' ' . self::text($row, 'currency', 'MXN');
        }
        if (!$contacts || !$priced) {
            return self::dialog($kind, $title, __('Para crear una oferta necesitas al menos un prospecto y una propiedad con precio.', 'wordpress-panel-crm'),
                '<div class="wppc-dialog-actions">' . $this->crm_link('/ofertas', __('Abrir ofertas en el CRM ↗', 'wordpress-panel-crm'), 'wppc-button wppc-button-outline') . '</div>');
        }
        $fields = self::field(__('Prospecto', 'wordpress-panel-crm'), self::options('contactId', $contacts, __('Selecciona un prospecto', 'wordpress-panel-crm'), true))
            . self::field(__('Propiedad', 'wordpress-panel-crm'), self::options('propertyId', $priced, __('Selecciona una propiedad', 'wordpress-panel-crm'), true))
            . self::field(__('Mensaje', 'wordpress-panel-crm'), '<textarea name="message" rows="3" maxlength="4000"></textarea>', $optional);
        return self::dialog($kind, $title, __('La oferta empieza con el precio de la propiedad y queda en negociación.', 'wordpress-panel-crm'), $this->create_form($kind, $fields, __('Crear oferta', 'wordpress-panel-crm')));
    }

    private function create_form(string $kind, string $fields, string $submit): string {
        return '<form class="wppc-form" data-wppc-form="wppc_create"><input type="hidden" name="kind" value="' . esc_attr($kind) . '"><input type="hidden" name="wppc_nonce" value="' . esc_attr(wp_create_nonce('wppc_panel_' . $this->wpUserId)) . '">'
            . $fields . '<p class="wppc-notice wppc-notice--error" role="alert" data-wppc-error hidden></p><div class="wppc-dialog-actions"><button class="wppc-button wppc-button-outline" type="button" data-wppc-close>'
            . esc_html__('Cancelar', 'wordpress-panel-crm') . '</button><button class="wppc-button wppc-button-primary" type="submit">' . esc_html($submit) . '</button></div></form>';
    }

    private static function field(string $label, string $control, string $hint = ''): string {
        return '<label class="wppc-field"><span>' . esc_html($label) . ($hint !== '' ? ' <small>' . esc_html($hint) . '</small>' : '') . '</span>' . $control . '</label>';
    }

    /** @param array<string,string> $options */
    private static function options(string $name, array $options, string $empty = '', bool $required = false, string $selected = ''): string {
        $out = '<select name="' . esc_attr($name) . '"' . ($required ? ' required' : '') . '>' . ($empty !== '' ? '<option value="">' . esc_html($empty) . '</option>' : '');
        foreach ($options as $value => $label) $out .= '<option value="' . esc_attr((string) $value) . '"' . selected($selected, (string) $value, false) . '>' . esc_html($label) . '</option>';
        return $out . '</select>';
    }

    /** Diseña el formulario que los visitantes llenan en el sitio. */
    private function forms(): string {
        $config = Lumark_Connect_Form::config();
        $connectionId = Wppc_Client::connection_id($this->wpUserId);
        $ready = Lumark_Connect_Form::default_connection() !== '';
        $out = self::heading(__('WORDPRESS · CAPTACIÓN', 'wordpress-panel-crm'), __('Formulario de prospectos', 'wordpress-panel-crm'), __('Diseña la captura que insertarás en una página de WordPress.', 'wordpress-panel-crm'),
            $ready ? self::pill(__('Listo para insertar', 'wordpress-panel-crm'), 'available') : self::pill(__('Falta activarlo', 'wordpress-panel-crm'), 'attention'));
        if ($connectionId === '') {
            return $out . '<p class="wppc-notice wppc-notice--error">' . esc_html__('Este sitio todavía no publica el inventario de tu CRM. Conéctalo en WordPress Panel CRM → Conexión y vuelve aquí.', 'wordpress-panel-crm') . '</p>';
        }
        if (!$ready) {
            $out .= '<p class="wppc-notice wppc-notice--error">' . esc_html__('El formulario aún no puede enviar datos. En el CRM abre Ajustes → Conexiones → WordPress Panel CRM, activa «Recibir datos desde WordPress» en este sitio y luego pulsa «Sincronizar ahora» en Conexión CRM.', 'wordpress-panel-crm') . '</p>';
        }
        $members = [];
        foreach ((array) ($this->panel['members'] ?? []) as $member) $members[self::text((array) $member, 'id')] = self::text((array) $member, 'name');
        $check = static fn(string $key, string $label, string $hint) => '<label class="wppc-setting-check"><input type="checkbox" name="' . $key . '" value="1" data-wppc-toggle="' . $key . '"' . checked($config[$key], true, false) . '><span><strong>'
            . esc_html($label) . '</strong><small>' . esc_html($hint) . '</small></span></label>';
        $settings = '<form class="wppc-form" data-wppc-form="wppc_form"><input type="hidden" name="wppc_nonce" value="' . esc_attr(wp_create_nonce('wppc_panel_' . $this->wpUserId)) . '">'
            . self::field(__('Nombre interno', 'wordpress-panel-crm'), '<input name="name" required maxlength="80" value="' . esc_attr((string) $config['name']) . '">')
            . self::field(__('Título que ve el visitante', 'wordpress-panel-crm'), '<input name="title" required maxlength="120" data-wppc-form-title value="' . esc_attr((string) $config['title']) . '">')
            . self::field(__('Prospectos asignados a', 'wordpress-panel-crm'), self::options('assignee', $members, __('Sin asignar', 'wordpress-panel-crm'), false, (string) $config['assignee']))
            . $check('email', __('Solicitar correo', 'wordpress-panel-crm'), __('Campo opcional', 'wordpress-panel-crm'))
            . $check('interest', __('Solicitar propiedad de interés', 'wordpress-panel-crm'), __('Lista tomada del inventario publicado', 'wordpress-panel-crm'))
            . $check('privacy', __('Incluir aceptación de privacidad', 'wordpress-panel-crm'), get_privacy_policy_url() !== '' ? __('No equivale a permiso de marketing por WhatsApp', 'wordpress-panel-crm') : __('Elige tu página en WordPress → Ajustes → Privacidad para enlazarla', 'wordpress-panel-crm'))
            . $check('detail', __('Mostrarlo en cada propiedad', 'wordpress-panel-crm'), __('Aparece en la ficha con la propiedad ya elegida', 'wordpress-panel-crm'))
            . '<p class="wppc-notice wppc-notice--error" role="alert" data-wppc-error hidden></p><button class="wppc-button wppc-button-primary" type="submit">' . esc_html__('Guardar formulario', 'wordpress-panel-crm') . '</button></form>';
        $code = '[lumark_lead_form id="' . Lumark_Connect_Form::ID . '"]';
        return $out . '<div class="wppc-form-layout">'
            . self::card(__('Configuración', 'wordpress-panel-crm'), __('El sitio enviará los registros al CRM de forma segura.', 'wordpress-panel-crm'), $settings)
            . self::card(__('Vista previa', 'wordpress-panel-crm'), __('Así lo verá una persona que visite tu sitio', 'wordpress-panel-crm'),
                '<div class="wppc-form-preview" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">' . Lumark_Connect_Form::render(null, true) . '</div>'
                . '<div class="wppc-shortcode-line"><span>' . esc_html__('Shortcode para WordPress', 'wordpress-panel-crm') . '</span><code>' . esc_html($code) . '</code><button class="wppc-text-link" type="button" data-wppc-copy="' . esc_attr($code) . '">'
                . esc_html__('Copiar', 'wordpress-panel-crm') . '</button></div>') . '</div>';
    }

    /** Fecha y hora del CRM (UTC) en la zona del negocio. */
    private function date(string $iso, bool $time = false): string {
        if ($iso === '') return '—';
        try {
            $date = (new DateTimeImmutable($iso))->setTimezone($this->timezone);
        } catch (Exception $error) {
            return '—';
        }
        return self::day($date->format('Y-m-d')) . ($time ? ' · ' . $date->format('h:i') . ($date->format('a') === 'am' ? ' a.m.' : ' p.m.') : '');
    }

    /** Un día del calendario (`YYYY-MM-DD`), sin conversión de zona. */
    private static function day(string $day): string {
        [$year, $month, $date] = array_pad(array_map('intval', explode('-', $day)), 3, 1);
        return $date . ' ' . substr(self::MONTHS[max(1, min(12, $month)) - 1], 0, 3) . ' ' . $year;
    }

    private static function ago(string $iso): string {
        $time = strtotime($iso);
        if (!$time) return '—';
        $minutes = max(0, intdiv(time() - $time, 60));
        if ($minutes < 1) return __('hace un momento', 'wordpress-panel-crm');
        if ($minutes < 60) return sprintf(__('hace %d min', 'wordpress-panel-crm'), $minutes);
        if ($minutes < 1440) return sprintf(__('hace %d h', 'wordpress-panel-crm'), intdiv($minutes, 60));
        return sprintf(__('hace %d d', 'wordpress-panel-crm'), intdiv($minutes, 1440));
    }

    private static function text(array $row, string $key, string $fallback = ''): string {
        $value = $row[$key] ?? null;
        return is_scalar($value) && trim((string) $value) !== '' ? (string) $value : $fallback;
    }

    private static function number($value): string {
        return is_numeric($value) ? number_format((float) $value, floor((float) $value) == (float) $value ? 0 : 1) : '0';
    }

    private static function money($cents, int $decimals = 2): string {
        $value = is_numeric($cents) ? ((float) $cents) / 100 : 0.0;
        return ($value < 0 ? '-$' : '$') . number_format(abs($value), $decimals);
    }

    /** `en_proceso` → «En proceso». */
    private static function label(string $value): string {
        $value = str_replace('_', ' ', $value);
        return mb_strtoupper(mb_substr($value, 0, 1)) . mb_substr($value, 1);
    }

    private static function initials(string $name, int $length = 2): string {
        $words = array_slice(preg_split('/\s+/u', trim($name), -1, PREG_SPLIT_NO_EMPTY) ?: [], 0, $length);
        return mb_strtoupper(implode('', array_map(static fn($word) => mb_substr($word, 0, 1), $words))) ?: '·';
    }

    private static function pill(string $label, string $tone): string {
        return $label === '' ? '' : '<span class="wppc-status-pill wppc-tone-' . esc_attr($tone) . '">' . esc_html($label) . '</span>';
    }

    private static function heading(string $eyebrow, string $title, string $lead, string $aside = '', string $extra = ''): string {
        return '<header class="wppc-page-heading"><div><p class="wppc-eyebrow">' . esc_html(mb_strtoupper($eyebrow)) . '</p><h2>' . esc_html($title) . '</h2><p class="wppc-subheading">' . esc_html($lead) . '</p>' . $extra . '</div>' . $aside . '</header>';
    }

    private static function card(string $title, string $lead, string $content, string $aside = '', string $class = ''): string {
        return '<article class="wppc-panel ' . esc_attr($class) . '"><div class="wppc-panel-heading"><div><h3>' . esc_html($title) . '</h3><p>' . esc_html($lead) . '</p></div>' . $aside . '</div>' . $content . '</article>';
    }

    /** @param array<int,array{0:string,1:string,2:string,3?:string}> $cards */
    private static function metrics(array $cards, bool $compact = false): string {
        $out = '<div class="wppc-metric-grid' . ($compact || count($cards) === 3 ? ' wppc-compact-grid' : '') . '">';
        foreach ($cards as $card) {
            $out .= '<article class="wppc-metric-card"><div class="wppc-metric-top"><span class="wppc-metric-label">' . esc_html($card[0]) . '</span>' . (isset($card[3]) ? '<span class="wppc-metric-icon" aria-hidden="true">' . esc_html($card[3]) . '</span>' : '')
                . '</div><strong class="wppc-metric-value">' . esc_html($card[1]) . '</strong>' . ($card[2] !== '' ? '<div class="wppc-metric-foot">' . esc_html($card[2]) . '</div>' : '') . '</article>';
        }
        return $out . '</div>';
    }

    private static function stats(string $class, array $rows): string {
        $out = '<div class="' . esc_attr($class) . '">';
        foreach ($rows as [$label, $value]) $out .= '<div><span>' . esc_html($label) . '</span><strong>' . esc_html($value) . '</strong></div>';
        return $out . '</div>';
    }

    private static function table(string $head, string $rows): string {
        return '<div class="wppc-table-wrap"><table><thead><tr>' . $head . '</tr></thead><tbody>' . $rows . '</tbody></table></div>';
    }

    /** Lista que `wppc-panel.js` filtra, pagina y exporta en el navegador. */
    private static function listing(string $toolbar, string $content, int $pageSize): string {
        return '<div data-wppc-list data-page-size="' . $pageSize . '">' . ($toolbar !== '' ? '<div class="wppc-toolbar">' . $toolbar . '</div>' : '') . $content . '</div>';
    }

    private static function search(string $placeholder): string {
        return '<label class="wppc-search-field"><span aria-hidden="true">⌕</span><input type="search" data-wppc-search placeholder="' . esc_attr($placeholder) . '" aria-label="' . esc_attr($placeholder) . '"></label>';
    }

    private static function select(string $field, string $all, array $values): string {
        $values = array_unique(array_filter(array_map('strval', $values), static fn($value) => $value !== ''));
        if (!$values) return '';
        $out = '<select class="wppc-select-button" data-wppc-filter="' . esc_attr($field) . '" aria-label="' . esc_attr($all) . '"><option value="">' . esc_html($all) . '</option>';
        foreach ($values as $value) $out .= '<option value="' . esc_attr($value) . '">' . esc_html($value) . '</option>';
        return $out . '</select>';
    }

    private static function pager(string $noun): string {
        return '<div class="wppc-table-bottom" data-wppc-pager><span>' . sprintf(esc_html__('Mostrando %1$s de %2$s %3$s', 'wordpress-panel-crm'), '<strong data-wppc-shown></strong>', '<span data-wppc-total></span>', esc_html($noun)) . '</span><div class="wppc-pagination" data-wppc-pages></div></div>';
    }

    private static function empty_filter(string $message, bool $visible): string {
        return '<p class="wppc-empty" data-wppc-empty' . ($visible ? '' : ' hidden') . '>' . esc_html($message) . '</p>';
    }

    private static function nothing(string $message): string {
        return '<p class="wppc-empty">' . esc_html($message) . '</p>';
    }
}
