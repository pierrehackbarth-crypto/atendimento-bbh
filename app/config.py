from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    openai_api_key: str = ""
    openai_transcription_model: str = "gpt-transcribe"
    openai_analysis_model: str = ""
    openai_use_files_api: bool = False
    openai_fake: bool = False  # somente testes/desenvolvimento: respostas simuladas, sem chamadas externas

    max_audio_upload_mb: int = 24
    max_recording_minutes: int = 90
    max_attachment_mb: int = 20
    max_attachments_per_attendance: int = 15
    temp_audio_ttl_hours: int = 72
    max_ai_calls_per_user_per_day: int = 200
    # Tramitação Inteligente (consultas da ficha): login OAuth feito pelo administrador; tokens criptografados aqui
    tramitacao_tokens_file: str = "./data/tramitacao.json"
    public_url: str = ""  # opcional: endereço público do THANOS (ex.: https://thanos.xxx.ts.net), para o retorno do login
    tramitacao_mcp_url: str = "https://planilha.tramitacaointeligente.com.br/mcp"

    database_url: str = "sqlite:///./data/atendimento.db"
    storage_dir: str = "./storage"
    prazos_dir: str = "./data/prazos"  # módulo amarelo (Controle de Prazos); dentro de data/, que entra no backup diário
    financeiro_dir: str = "./data/financeiro"  # módulo verde (Financeiro – RPV Bancos); também dentro de data/
    avisos_dir: str = "./data/avisos"  # sininho: avisos de mudanças feitas por outra pessoa (dentro de data/, entra no backup)
    assinaturas_dir: str = "./data/assinaturas"  # assinatura eletrônica do kit (envelopes do Tramitação acompanhados)
    painel_dir: str = "./data/painel"  # módulo roxo (Meu Painel): casos, pedidos de documento, e-mails do INSS
    storage_audio_dir: str = "./storage_audio_tmp"  # áudio temporário: diretório separado, fora das rotinas de backup
    storage_encryption_key: str = ""
    # chave das senhas gov.br dos clientes: FORA da pasta do sistema, para não ir no backup junto com o banco
    govbr_key_file: str = "~/.thanos/chave-senhas-govbr.key"
    # chat interno: as conversas ficam guardadas para sempre; cada pessoa vê só os últimos N dias, o administrador vê tudo
    chat_dias_visiveis: int = 30
    session_cookie_secure: bool = True
    session_hours: int = 12
    run_worker_in_process: bool = True
    worker_poll_seconds: float = 2.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
